from __future__ import annotations

import base64
import io
import math
import os
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="Ask Your Data - Python Analytics Service", version="1.0.0")


def to_python_scalar(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, (float, np.floating)):
        if math.isnan(float(val)) or math.isinf(float(val)):
            return None
        return round(float(val), 4)
    if isinstance(val, (int, np.integer)):
        return int(val)
    if isinstance(val, (bool, np.bool_)):
        return bool(val)
    if isinstance(val, pd.Timestamp):
        return val.isoformat()
    if pd.isna(val):
        return None
    return str(val)


def load_dataframe(
    file_path: Optional[str] = None,
    file_format: Optional[str] = None,
    file_content_base64: Optional[str] = None,
) -> pd.DataFrame:
    ext = (file_format or (os.path.splitext(file_path)[1].lstrip(".") if file_path else "")).lower()

    if file_content_base64:
        try:
            raw_bytes = base64.b64decode(file_content_base64)
            buffer = io.BytesIO(raw_bytes)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 dataset payload: {exc}")
        source: Any = buffer
    else:
        if not file_path or not os.path.exists(file_path):
            raise HTTPException(status_code=404, detail=f"Dataset file not found: {file_path}")
        source = file_path

    try:
        if ext == "csv":
            try:
                df = pd.read_csv(source, low_memory=False)
            except UnicodeDecodeError:
                if isinstance(source, io.BytesIO):
                    source.seek(0)
                df = pd.read_csv(source, encoding="latin1", low_memory=False)
        elif ext in ("xlsx", "xls"):
            df = pd.read_excel(source)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {ext}")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse dataset: {exc}")

    # Clean column names slightly if unnamed or whitespace padded
    df.columns = [str(c).strip() if str(c).strip() else f"Column_{idx + 1}" for idx, c in enumerate(df.columns)]
    return df


def infer_column_type(series: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(series):
        return "boolean"
    if pd.api.types.is_numeric_dtype(series):
        return "numeric"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "datetime"

    non_null = series.dropna()
    if len(non_null) == 0:
        return "categorical"

    # Try parsing datetime if string looks date-like
    sample = non_null.astype(str).head(50)
    if any(any(ch in val for ch in ("-", "/")) for val in sample):
        try:
            parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
            if parsed.notna().mean() >= 0.8:
                return "datetime"
        except Exception:
            pass
    return "categorical"


def try_parse_datetime(series: pd.Series) -> pd.Series:
    if pd.api.types.is_datetime64_any_dtype(series):
        return series
    return pd.to_datetime(series, errors="coerce", format="mixed")


class FileRequest(BaseModel):
    filePath: Optional[str] = None
    fileFormat: Optional[str] = None
    fileContentBase64: Optional[str] = None


class FilterItem(BaseModel):
    column: str
    operator: str = "eq"
    value: Any = None


class MetricItem(BaseModel):
    column: str
    agg: str = "sum"
    alias: Optional[str] = None


class QueryPlan(BaseModel):
    operation: str = "aggregate"
    filters: List[FilterItem] = Field(default_factory=list)
    groupBy: List[str] = Field(default_factory=list)
    metrics: List[MetricItem] = Field(default_factory=list)
    dateColumn: Optional[str] = None
    timeBucket: Optional[str] = None
    xColumn: Optional[str] = None
    yColumn: Optional[str] = None
    targetColumn: Optional[str] = None
    sortBy: Optional[str] = None
    sortOrder: str = "desc"
    limit: int = 25
    chartType: Optional[str] = None
    title: Optional[str] = None


class ExecuteRequest(BaseModel):
    filePath: Optional[str] = None
    fileFormat: Optional[str] = None
    fileContentBase64: Optional[str] = None
    plan: QueryPlan


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "python-analytics",
        "pandasVersion": pd.__version__,
        "numpyVersion": np.__version__,
    }


@app.post("/profile")
def profile_dataset(req: FileRequest) -> Dict[str, Any]:
    df = load_dataframe(req.filePath, req.fileFormat, req.fileContentBase64)
    row_count = int(len(df))
    col_count = int(len(df.columns))
    duplicate_rows = int(df.duplicated().sum())
    missing_cells = int(df.isna().sum().sum())

    columns_meta: List[Dict[str, Any]] = []
    for col in df.columns:
        s = df[col]
        inferred = infer_column_type(s)
        missing = int(s.isna().sum())
        unique_cnt = int(s.nunique(dropna=True))
        samples = [to_python_scalar(v) for v in s.dropna().head(5).tolist()]

        meta: Dict[str, Any] = {
            "name": col,
            "dtype": str(s.dtype),
            "inferredType": inferred,
            "missingCount": missing,
            "missingPct": round((missing / row_count) * 100, 2) if row_count else 0.0,
            "uniqueCount": unique_cnt,
            "sampleValues": samples,
        }

        if inferred == "numeric":
            num = pd.to_numeric(s, errors="coerce").dropna()
            if len(num) > 0:
                meta.update(
                    {
                        "min": to_python_scalar(num.min()),
                        "max": to_python_scalar(num.max()),
                        "sum": to_python_scalar(num.sum()),
                        "mean": to_python_scalar(num.mean()),
                        "median": to_python_scalar(num.median()),
                        "std": to_python_scalar(num.std(ddof=1)) if len(num) > 1 else 0.0,
                        "q25": to_python_scalar(num.quantile(0.25)),
                        "q75": to_python_scalar(num.quantile(0.75)),
                    }
                )
        elif inferred == "categorical":
            vc = s.dropna().astype(str).value_counts().head(5)
            meta["topValues"] = [{"value": str(k), "count": int(v)} for k, v in vc.items()]
        elif inferred == "datetime":
            dt = try_parse_datetime(s).dropna()
            if len(dt) > 0:
                meta["minDate"] = dt.min().isoformat()
                meta["maxDate"] = dt.max().isoformat()

        columns_meta.append(meta)

    preview_df = df.head(25)
    preview_rows = [
        {str(k): to_python_scalar(v) for k, v in row.items()}
        for row in preview_df.to_dict(orient="records")
    ]

    total_cells = max(row_count * col_count, 1)
    completeness = round(((total_cells - missing_cells) / total_cells) * 100, 2)

    return {
        "rowCount": row_count,
        "columnCount": col_count,
        "duplicateRowCount": duplicate_rows,
        "missingCellCount": missing_cells,
        "completenessPct": completeness,
        "columns": columns_meta,
        "preview": preview_rows,
    }


def apply_filters(df: pd.DataFrame, filters: List[FilterItem]) -> pd.DataFrame:
    filtered = df.copy()
    for f in filters:
        if f.column not in filtered.columns:
            continue
        col = filtered[f.column]
        op = (f.operator or "eq").lower()
        val = f.value

        if op in ("gt", "gte", "lt", "lte"):
            num_col = pd.to_numeric(col, errors="coerce")
            try:
                num_val = float(val)
            except (TypeError, ValueError):
                continue
            if op == "gt":
                filtered = filtered[num_col > num_val]
            elif op == "gte":
                filtered = filtered[num_col >= num_val]
            elif op == "lt":
                filtered = filtered[num_col < num_val]
            elif op == "lte":
                filtered = filtered[num_col <= num_val]
        elif op == "contains":
            filtered = filtered[col.astype(str).str.contains(str(val), case=False, na=False)]
        elif op == "neq":
            filtered = filtered[col.astype(str).str.lower() != str(val).lower()]
        else:  # eq
            if pd.api.types.is_numeric_dtype(col):
                try:
                    filtered = filtered[pd.to_numeric(col, errors="coerce") == float(val)]
                    continue
                except (TypeError, ValueError):
                    pass
            filtered = filtered[col.astype(str).str.lower() == str(val).lower()]
    return filtered


def format_time_bucket(dt_series: pd.Series, bucket: str) -> pd.Series:
    b = (bucket or "month").lower()
    if b == "day":
        return dt_series.dt.strftime("%Y-%m-%d")
    if b == "week":
        return dt_series.dt.to_period("W").astype(str)
    if b == "quarter":
        return dt_series.dt.to_period("Q").astype(str)
    if b == "year":
        return dt_series.dt.strftime("%Y")
    return dt_series.dt.strftime("%Y-%m")


@app.post("/execute")
def execute_plan(req: ExecuteRequest) -> Dict[str, Any]:
    df = load_dataframe(req.filePath, req.fileFormat, req.fileContentBase64)
    plan = req.plan
    limit = max(1, min(int(plan.limit or 25), 250))

    filtered = apply_filters(df, plan.filters)
    op = (plan.operation or "aggregate").lower()

    numeric_cols = [c for c in filtered.columns if infer_column_type(filtered[c]) == "numeric"]
    categorical_cols = [c for c in filtered.columns if infer_column_type(filtered[c]) == "categorical"]
    date_cols = [c for c in filtered.columns if infer_column_type(filtered[c]) == "datetime"]

    if op in ("summary", "describe"):
        target_cols = [plan.targetColumn] if plan.targetColumn and plan.targetColumn in filtered.columns else numeric_cols[:8]
        rows = []
        for col in target_cols:
            num = pd.to_numeric(filtered[col], errors="coerce").dropna()
            if len(num) == 0:
                continue
            rows.append(
                {
                    "column": col,
                    "count": int(len(num)),
                    "sum": to_python_scalar(num.sum()),
                    "mean": to_python_scalar(num.mean()),
                    "median": to_python_scalar(num.median()),
                    "std": to_python_scalar(num.std(ddof=1)) if len(num) > 1 else 0.0,
                    "min": to_python_scalar(num.min()),
                    "max": to_python_scalar(num.max()),
                }
            )
        return {
            "operation": "summary",
            "matchedRows": int(len(filtered)),
            "rows": rows,
            "numericSummary": {"matchedRows": int(len(filtered)), "columnsSummarized": len(rows)},
            "chartSuggestion": {
                "chartType": "bar",
                "xKey": "column",
                "yKeys": ["mean"] if rows else [],
                "title": plan.title or "Numeric Column Summary",
            },
        }

    if op == "trend":
        date_col = plan.dateColumn if plan.dateColumn in filtered.columns else (date_cols[0] if date_cols else None)
        if not date_col:
            raise HTTPException(status_code=400, detail="No datetime column available for trend analysis.")
        work = filtered.copy()
        work["_dt"] = try_parse_datetime(work[date_col])
        work = work.dropna(subset=["_dt"]).sort_values("_dt")
        bucket = plan.timeBucket or "month"
        work["_period"] = format_time_bucket(work["_dt"], bucket)

        metrics = plan.metrics or (
            [MetricItem(column=numeric_cols[0], agg="sum", alias=numeric_cols[0])]
            if numeric_cols
            else [MetricItem(column=date_col, agg="count", alias="count")]
        )
        agg_dict: Dict[str, Any] = {}
        y_keys: List[str] = []
        for m in metrics:
            col_name = m.column if m.column in work.columns else (numeric_cols[0] if numeric_cols else date_col)
            alias = m.alias or f"{m.agg}_{col_name}"
            agg_fn = "mean" if m.agg in ("avg", "mean") else m.agg
            if agg_fn not in ("sum", "mean", "count", "min", "max", "median"):
                agg_fn = "sum"
            if agg_fn != "count":
                work[col_name] = pd.to_numeric(work[col_name], errors="coerce")
            agg_dict[alias] = (col_name, agg_fn)
            y_keys.append(alias)

        grouped = work.groupby("_period", sort=True).agg(**agg_dict).reset_index()
        grouped = grouped.rename(columns={"_period": "period"}).head(limit)
        rows = [{str(k): to_python_scalar(v) for k, v in r.items()} for r in grouped.to_dict(orient="records")]

        growth_pct = None
        if len(rows) >= 2 and y_keys:
            first_v = rows[0].get(y_keys[0])
            last_v = rows[-1].get(y_keys[0])
            if isinstance(first_v, (int, float)) and isinstance(last_v, (int, float)) and first_v != 0:
                growth_pct = round(((last_v - first_v) / abs(first_v)) * 100, 2)

        return {
            "operation": "trend",
            "matchedRows": int(len(filtered)),
            "rows": rows,
            "numericSummary": {
                "matchedRows": int(len(filtered)),
                "periods": len(rows),
                "growthPct": growth_pct,
                "primaryMetric": y_keys[0] if y_keys else None,
            },
            "chartSuggestion": {
                "chartType": plan.chartType or "line",
                "xKey": "period",
                "yKeys": y_keys,
                "title": plan.title or f"Trend over {date_col} ({bucket})",
            },
        }

    if op in ("correlation", "scatter"):
        x_col = plan.xColumn if plan.xColumn in filtered.columns else (numeric_cols[0] if len(numeric_cols) >= 1 else None)
        y_col = plan.yColumn if plan.yColumn in filtered.columns else (numeric_cols[1] if len(numeric_cols) >= 2 else x_col)
        if not x_col or not y_col:
            raise HTTPException(status_code=400, detail="Two numeric columns are required for correlation/scatter.")
        pair = pd.DataFrame(
            {
                x_col: pd.to_numeric(filtered[x_col], errors="coerce"),
                y_col: pd.to_numeric(filtered[y_col], errors="coerce"),
            }
        ).dropna()
        corr = float(pair[x_col].corr(pair[y_col])) if len(pair) > 1 else 0.0
        if math.isnan(corr):
            corr = 0.0
        sampled = pair.head(min(limit, 250))
        rows = [{str(k): to_python_scalar(v) for k, v in r.items()} for r in sampled.to_dict(orient="records")]
        return {
            "operation": "scatter",
            "matchedRows": int(len(pair)),
            "rows": rows,
            "numericSummary": {
                "matchedRows": int(len(pair)),
                "pearsonCorrelation": round(corr, 4),
                "xColumn": x_col,
                "yColumn": y_col,
            },
            "chartSuggestion": {
                "chartType": "scatter",
                "xKey": x_col,
                "yKeys": [y_col],
                "title": plan.title or f"{y_col} vs {x_col} (r = {round(corr, 2)})",
            },
        }

    if op in ("outliers", "anomalies"):
        target = plan.targetColumn if plan.targetColumn in filtered.columns else (numeric_cols[0] if numeric_cols else None)
        if not target:
            raise HTTPException(status_code=400, detail="No numeric column found for outlier detection.")
        num = pd.to_numeric(filtered[target], errors="coerce")
        valid = filtered[num.notna()].copy()
        valid["_val"] = num[num.notna()]
        q1 = float(valid["_val"].quantile(0.25))
        q3 = float(valid["_val"].quantile(0.75))
        iqr = q3 - q1
        low = q1 - 1.5 * iqr
        high = q3 + 1.5 * iqr
        mean_v = float(valid["_val"].mean())
        std_v = float(valid["_val"].std(ddof=1)) if len(valid) > 1 else 0.0
        outliers = valid[(valid["_val"] < low) | (valid["_val"] > high)].copy()
        if std_v > 0:
            outliers["z_score"] = ((outliers["_val"] - mean_v) / std_v).round(2)
        outliers = outliers.drop(columns=["_val"]).head(limit)
        rows = [{str(k): to_python_scalar(v) for k, v in r.items()} for r in outliers.to_dict(orient="records")]
        return {
            "operation": "outliers",
            "matchedRows": int(len(outliers)),
            "rows": rows,
            "numericSummary": {
                "targetColumn": target,
                "outlierCount": int(len(outliers)),
                "iqrLowerBound": round(low, 2),
                "iqrUpperBound": round(high, 2),
                "mean": round(mean_v, 2),
                "std": round(std_v, 2),
            },
            "chartSuggestion": {
                "chartType": "table",
                "xKey": categorical_cols[0] if categorical_cols else target,
                "yKeys": [target],
                "title": plan.title or f"Outliers in {target}",
            },
        }

    if op in ("filter_rows", "list"):
        work = filtered.copy()
        if plan.sortBy and plan.sortBy in work.columns:
            work = work.sort_values(plan.sortBy, ascending=(plan.sortOrder.lower() == "asc"))
        work = work.head(limit)
        rows = [{str(k): to_python_scalar(v) for k, v in r.items()} for r in work.to_dict(orient="records")]
        return {
            "operation": "filter_rows",
            "matchedRows": int(len(filtered)),
            "rows": rows,
            "numericSummary": {"matchedRows": int(len(filtered)), "returnedRows": len(rows)},
            "chartSuggestion": {
                "chartType": "table",
                "xKey": list(work.columns)[0] if len(work.columns) else "",
                "yKeys": numeric_cols[:2],
                "title": plan.title or "Filtered Records",
            },
        }

    # Default: aggregate (with optional groupBy)
    group_cols = [g for g in plan.groupBy if g in filtered.columns]
    metrics = plan.metrics
    if not metrics:
        if numeric_cols:
            metrics = [MetricItem(column=numeric_cols[0], agg="sum", alias=numeric_cols[0])]
        elif len(filtered.columns) > 0:
            metrics = [MetricItem(column=filtered.columns[0], agg="count", alias="count")]

    work = filtered.copy()
    if not group_cols:
        # Scalar KPI aggregation across entire filtered dataset
        kpi_row: Dict[str, Any] = {"matchedRows": int(len(work))}
        for m in metrics:
            col_name = m.column if m.column in work.columns else (numeric_cols[0] if numeric_cols else work.columns[0])
            alias = m.alias or f"{m.agg}_{col_name}"
            agg_fn = "mean" if m.agg in ("avg", "mean") else m.agg
            if agg_fn == "count":
                kpi_row[alias] = int(work[col_name].notna().sum())
            else:
                num = pd.to_numeric(work[col_name], errors="coerce").dropna()
                if len(num) == 0:
                    kpi_row[alias] = 0
                elif agg_fn == "sum":
                    kpi_row[alias] = to_python_scalar(num.sum())
                elif agg_fn == "mean":
                    kpi_row[alias] = to_python_scalar(num.mean())
                elif agg_fn == "median":
                    kpi_row[alias] = to_python_scalar(num.median())
                elif agg_fn == "min":
                    kpi_row[alias] = to_python_scalar(num.min())
                elif agg_fn == "max":
                    kpi_row[alias] = to_python_scalar(num.max())
                elif agg_fn == "std":
                    kpi_row[alias] = to_python_scalar(num.std(ddof=1)) if len(num) > 1 else 0.0
                else:
                    kpi_row[alias] = to_python_scalar(num.sum())

        return {
            "operation": "aggregate",
            "matchedRows": int(len(work)),
            "rows": [kpi_row],
            "numericSummary": kpi_row,
            "chartSuggestion": {
                "chartType": "kpi",
                "xKey": "matchedRows",
                "yKeys": [k for k in kpi_row.keys() if k != "matchedRows"],
                "title": plan.title or "Summary Metrics",
            },
        }

    # Grouped aggregation
    agg_dict: Dict[str, Any] = {}
    y_keys: List[str] = []
    for m in metrics:
        col_name = m.column if m.column in work.columns else (numeric_cols[0] if numeric_cols else group_cols[0])
        alias = m.alias or f"{m.agg}_{col_name}"
        agg_fn = "mean" if m.agg in ("avg", "mean") else m.agg
        if agg_fn not in ("sum", "mean", "count", "min", "max", "median", "std"):
            agg_fn = "sum"
        if agg_fn != "count":
            work[col_name] = pd.to_numeric(work[col_name], errors="coerce")
        agg_dict[alias] = (col_name, agg_fn)
        y_keys.append(alias)

    grouped = work.groupby(group_cols, dropna=False).agg(**agg_dict).reset_index()
    sort_col = plan.sortBy if plan.sortBy in grouped.columns else (y_keys[0] if y_keys else group_cols[0])
    grouped = grouped.sort_values(sort_col, ascending=(plan.sortOrder.lower() == "asc")).head(limit)

    rows = [{str(k): to_python_scalar(v) for k, v in r.items()} for r in grouped.to_dict(orient="records")]
    total_primary = None
    if y_keys:
        vals = [r[y_keys[0]] for r in rows if isinstance(r.get(y_keys[0]), (int, float))]
        if vals:
            total_primary = round(sum(vals), 2)

    suggested_chart = plan.chartType or ("pie" if len(rows) <= 6 and len(y_keys) == 1 else "bar")
    return {
        "operation": "aggregate",
        "matchedRows": int(len(work)),
        "rows": rows,
        "numericSummary": {
            "matchedRows": int(len(work)),
            "groupCount": len(rows),
            "primaryMetric": y_keys[0] if y_keys else None,
            "topGroup": rows[0].get(group_cols[0]) if rows else None,
            "topValue": rows[0].get(y_keys[0]) if rows and y_keys else None,
            "displayedTotal": total_primary,
        },
        "chartSuggestion": {
            "chartType": suggested_chart,
            "xKey": group_cols[0],
            "yKeys": y_keys,
            "title": plan.title or f"{', '.join(y_keys)} by {group_cols[0]}",
        },
    }


@app.post("/insights")
def generate_insights(req: FileRequest) -> Dict[str, Any]:
    df = load_dataframe(req.filePath, req.fileFormat, req.fileContentBase64)
    row_count = len(df)
    if row_count == 0:
        return {
            "topPerformers": [],
            "comparisons": [],
            "anomalies": [],
            "trends": [],
            "recommendations": ["Upload a dataset with at least 1 row to generate analytical insights."],
        }
    # Sample large datasets for fast statistical insights without memory spikes
    if row_count > 100_000:
        df = df.sample(n=100_000, random_state=42)
        row_count = len(df)

    numeric_cols = [c for c in df.columns if infer_column_type(df[c]) == "numeric"]
    categorical_cols = [
        c for c in df.columns
        if infer_column_type(df[c]) == "categorical" and 2 <= df[c].nunique(dropna=True) <= max(30, int(row_count * 0.5))
    ]
    date_cols = [c for c in df.columns if infer_column_type(df[c]) == "datetime"]

    primary_metric = None
    for candidate in numeric_cols:
        low = candidate.lower()
        if any(k in low for k in ("revenue", "sales", "amount", "profit", "price", "total", "mrr", "arr", "value")):
            primary_metric = candidate
            break
    if not primary_metric and numeric_cols:
        primary_metric = numeric_cols[0]

    top_performers: List[Dict[str, Any]] = []
    comparisons: List[Dict[str, Any]] = []
    anomalies: List[Dict[str, Any]] = []
    trends: List[Dict[str, Any]] = []
    recommendations: List[str] = []

    # 1. Top performing categories / products
    if primary_metric and categorical_cols:
        metric_series = pd.to_numeric(df[primary_metric], errors="coerce")
        total_metric = float(metric_series.sum())
        for cat in categorical_cols[:2]:
            temp = pd.DataFrame({cat: df[cat].fillna("Unknown").astype(str), primary_metric: metric_series}).dropna()
            grp = temp.groupby(cat)[primary_metric].agg(["sum", "mean", "count"]).sort_values("sum", ascending=False)
            if len(grp) == 0:
                continue
            top_row = grp.iloc[0]
            bottom_row = grp.iloc[-1]
            top_name = str(grp.index[0])
            bottom_name = str(grp.index[-1])
            share = round((float(top_row["sum"]) / total_metric) * 100, 1) if total_metric else 0.0
            top_performers.append(
                {
                    "dimension": cat,
                    "metric": primary_metric,
                    "topSegment": top_name,
                    "totalValue": to_python_scalar(top_row["sum"]),
                    "avgValue": to_python_scalar(top_row["mean"]),
                    "recordCount": int(top_row["count"]),
                    "sharePct": share,
                    "breakdown": [
                        {
                            "name": str(idx),
                            "total": to_python_scalar(r["sum"]),
                            "average": to_python_scalar(r["mean"]),
                            "count": int(r["count"]),
                        }
                        for idx, r in grp.head(5).iterrows()
                    ],
                }
            )
            if len(grp) >= 2 and float(bottom_row["sum"]) != 0:
                ratio = round(float(top_row["sum"]) / abs(float(bottom_row["sum"])), 2)
                comparisons.append(
                    {
                        "title": f"{cat}: {top_name} vs {bottom_name}",
                        "summary": f"'{top_name}' leads {cat} with {to_python_scalar(top_row['sum'])} in {primary_metric} ({share}% of total), which is {ratio}x '{bottom_name}' ({to_python_scalar(bottom_row['sum'])}).",
                        "topSegment": top_name,
                        "bottomSegment": bottom_name,
                        "ratio": ratio,
                    }
                )
            if share >= 35:
                recommendations.append(
                    f"High concentration in {cat}: '{top_name}' accounts for {share}% of total {primary_metric}. Consider diversifying growth across secondary {cat} segments."
                )
            else:
                recommendations.append(
                    f"Scale top-performing {cat} '{top_name}' ({share}% share of {primary_metric}) while auditing underperforming '{bottom_name}' for margin or conversion improvements."
                )

    # 2. Statistical anomalies (IQR + Z-score)
    for num_col in numeric_cols[:4]:
        s = pd.to_numeric(df[num_col], errors="coerce").dropna()
        if len(s) < 6:
            continue
        q1 = float(s.quantile(0.25))
        q3 = float(s.quantile(0.75))
        iqr = q3 - q1
        if iqr <= 0:
            continue
        low, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        outliers = s[(s < low) | (s > high)]
        if len(outliers) > 0:
            anomalies.append(
                {
                    "column": num_col,
                    "outlierCount": int(len(outliers)),
                    "outlierPct": round((len(outliers) / len(s)) * 100, 2),
                    "expectedRange": [round(low, 2), round(high, 2)],
                    "maxOutlier": to_python_scalar(outliers.max()),
                    "minOutlier": to_python_scalar(outliers.min()),
                    "description": f"Detected {len(outliers)} statistical outliers in {num_col} outside [{round(low, 2)}, {round(high, 2)}].",
                }
            )
            recommendations.append(
                f"Investigate {len(outliers)} anomalous values in {num_col} (range {to_python_scalar(outliers.min())} to {to_python_scalar(outliers.max())}) to verify data accuracy or capture high-value drivers."
            )

    # 3. Time-series trends and correlations
    if date_cols and primary_metric:
        dcol = date_cols[0]
        work = df[[dcol, primary_metric]].copy()
        work["_dt"] = try_parse_datetime(work[dcol])
        work[primary_metric] = pd.to_numeric(work[primary_metric], errors="coerce")
        work = work.dropna().sort_values("_dt")
        if len(work) >= 3:
            work["_month"] = work["_dt"].dt.strftime("%Y-%m")
            monthly = work.groupby("_month")[primary_metric].sum().reset_index()
            if len(monthly) >= 2:
                first_v = float(monthly.iloc[0][primary_metric])
                last_v = float(monthly.iloc[-1][primary_metric])
                pct_change = round(((last_v - first_v) / abs(first_v)) * 100, 2) if first_v != 0 else 0.0
                direction = "upward" if pct_change > 3 else ("downward" if pct_change < -3 else "stable")
                trends.append(
                    {
                        "type": "time_series",
                        "dateColumn": dcol,
                        "metric": primary_metric,
                        "direction": direction,
                        "changePct": pct_change,
                        "series": [
                            {"period": str(r["_month"]), "value": to_python_scalar(r[primary_metric])}
                            for _, r in monthly.iterrows()
                        ],
                        "description": f"{primary_metric} shows a {direction} trend of {pct_change}% from {monthly.iloc[0]['_month']} to {monthly.iloc[-1]['_month']}.",
                    }
                )
                if pct_change < -5:
                    recommendations.append(
                        f"{primary_metric} declined {abs(pct_change)}% between {monthly.iloc[0]['_month']} and {monthly.iloc[-1]['_month']}. Prioritize root-cause cohort analysis on recent periods."
                    )
                elif pct_change > 10:
                    recommendations.append(
                        f"{primary_metric} grew {pct_change}% over the observed timeline; forecast capacity and inventory to sustain momentum."
                    )

    # Pairwise strong correlations
    if len(numeric_cols) >= 2:
        num_df = df[numeric_cols[:6]].apply(pd.to_numeric, errors="coerce")
        corr_matrix = num_df.corr()
        cols_list = list(corr_matrix.columns)
        for i in range(len(cols_list)):
            for j in range(i + 1, len(cols_list)):
                r_val = corr_matrix.iloc[i, j]
                if pd.notna(r_val) and abs(float(r_val)) >= 0.6:
                    trends.append(
                        {
                            "type": "correlation",
                            "columns": [cols_list[i], cols_list[j]],
                            "correlation": round(float(r_val), 3),
                            "description": f"Strong {'positive' if r_val > 0 else 'negative'} correlation (r = {round(float(r_val), 2)}) between {cols_list[i]} and {cols_list[j]}.",
                        }
                    )

    missing_total = int(df.isna().sum().sum())
    dup_total = int(df.duplicated().sum())
    if missing_total > 0 or dup_total > 0:
        recommendations.append(
            f"Data hygiene opportunity: {missing_total} missing cells and {dup_total} duplicate rows detected. Cleaning these will improve analytical precision."
        )

    if not recommendations:
        recommendations.append("Dataset appears well-balanced with consistent distributions across primary metrics.")

    return {
        "topPerformers": top_performers,
        "comparisons": comparisons,
        "anomalies": anomalies,
        "trends": trends,
        "recommendations": recommendations[:6],
    }
