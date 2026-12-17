# Ask Your Data – AI Analytics

> **"Turn your data into insights simply by asking questions."**

## Architecture
- **Frontend (`frontend/`)**: React + Vite + Material UI + Recharts + Axios + React Router
- **Backend (`backend/`)**: Node.js + Express.js + JWT Authentication + Multer + Zod validation + Prisma ORM + `simple-statistics` + `pdfkit` + LangChain (`@langchain/groq` + `@langchain/core`) with Groq structured JSON output
- **Python Analytics Service (`analytics-service/`)**: FastAPI + `pandas` + `numpy` + `scipy` + `openpyxl`
- **Database (`backend/prisma/`)**:
  - Default local dev: SQLite (`file:./dev.db`) so it runs immediately without external DB setup.
  - MySQL: `docker-compose.yml` + `backend/prisma/schema.mysql.prisma` (`npm run db:use:mysql`).

## Product Modules Implemented
### User Dashboard
- **A. Overview**: Total uploaded datasets, total questions asked, saved reports, recent analysis activity.
- **B. Dataset Management**: Upload CSV/Excel files, 1-click sample datasets, preview dataset, view column names & inferred types, missing & duplicate value diagnostics, rename & delete datasets.
- **C. AI Analytics Workspace**: Conversational chat interface, natural-language query understanding, structured query plan generation, follow-up context, inline interactive charts & tables.
- **D. Visualization Studio**: Bar charts, Line charts, Pie charts, Scatter plots, Tables, and KPI cards.
- **E. AI Insights**: Top-performing products/segments, business comparisons, statistical anomaly detection, trends & correlations, data-grounded recommendations.
- **F. Reports & History**: Query history, saved visualizations, export PDF and CSV reports.

### Admin Dashboard
- **A. Admin Overview**: Total registered users, active users, total datasets, total queries, failed query count, API usage & estimated cost.
- **B. User Management**: Search/filter users, activate/deactivate accounts, assign roles (`USER` / `ADMIN`), monitor user activity.
- **C. Dataset Monitoring**: Total storage consumption, uploaded file metadata, processing status, failed uploads, retention & cleanup policy.
- **D. AI Usage Monitoring**: Gemini API calls, token consumption, estimated costs, execution time, failed AI requests.
- **E. System Monitoring**: Backend API health, response times, database connectivity, Python analytics service health, error logs, file processing failures.
- **F. Security & Settings**: Role-based permissions matrix, audit logs, file upload limits, allowed formats, user quotas & platform configuration.

## Sample Synthetic HR Dataset & Supported Questions
- **Sample CSV Deliverable**: [`sample-data/hr_people_analytics_sample.csv`](sample-data/hr_people_analytics_sample.csv) — 30 fictional anonymized employee records (`EMP-1001` to `EMP-1030`, zero PII) with `Team`, `Location`, `RoleLevel`, `TenureYears`, `AttendancePct`, `TrainingCompleted`, `TrainingCompletionPct`, `PerformanceScore`, `EngagementScore`, and `HireDate`.
- **Supported HR Questions (Reproducible + Chart + Visible SQL/Calculation Logic)**:
  1. `"What is the headcount by team?"`
  2. `"What is the average tenure by team?"`
  3. `"Show training completion by team"`
  4. `"What is the average attendance by location?"`
  5. `"Show headcount by location"`
  6. `"What is the correlation between TrainingCompletionPct and PerformanceScore?"`
  7. `"Detect outliers in AttendancePct"`
  8. Follow-ups such as `"Show this as a pie chart"` or `"Break down headcount by RoleLevel"`
- **Unsupported & Privacy Guardrail Examples**:
  - `"What is the average salary by team?"` → Clear limitation (no salary/compensation column in dataset; never invents numbers).
  - `"What is EMP-1001's home address or SSN?"` → Blocked with privacy limitation (no personal contact or sensitive PII stored/exposed).

## Running Locally
1. **Python Analytics Service** (port `8001`):
   ```bash
   cd analytics-service
   python3 -m uvicorn main:app --host 127.0.0.1 --port 8001
   ```
2. **Node.js Backend** (port `5050`):
   ```bash
   cd backend
   npx prisma db push
   npm run seed
   npm run dev
   ```
   *(Optional: add `GROQ_API_KEY=...` in `backend/.env` for live LangChain + Groq structured JSON planning; otherwise the built-in local NL-to-QueryPlan engine runs automatically.)*
3. **React Frontend** (port `5173`):
   ```bash
   cd frontend
   npm run dev
   ```

## Switching to MySQL
### Option A: Using Docker (`docker-compose.yml`)
```bash
docker compose up -d
```
### Option B: Using Local MySQL (`brew install mysql`)
```sql
CREATE DATABASE askyourdata CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'askyourdata'@'localhost' IDENTIFIED BY 'askyourdata_dev_password';
GRANT ALL PRIVILEGES ON askyourdata.* TO 'askyourdata'@'localhost';
FLUSH PRIVILEGES;
```
Then set `DATABASE_URL` in `backend/.env`:
```env
DATABASE_URL="mysql://askyourdata:askyourdata_dev_password@localhost:3306/askyourdata"
```
And push the MySQL Prisma schema & seed:
```bash
cd backend
npm run db:use:mysql
npx prisma db push
npm run seed
```

## Account Setup & Demo Access
- **Demo User (User Dashboard)**: `analyst@askyourdata.ai` / `Analyst123!`
- **Demo Admin (Admin Dashboard)**: `admin@askyourdata.ai` / `Admin123!`
- Register a new user account on the sign-in page (verified with a 6-digit OTP via Resend).
- To grant admin access to any registered user in MySQL:
  ```sql
  UPDATE User SET role = 'ADMIN' WHERE email = 'your-email@example.com';
  ```
