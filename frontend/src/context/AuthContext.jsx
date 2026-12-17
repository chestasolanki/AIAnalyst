import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('ayd_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const token = localStorage.getItem('ayd_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
      localStorage.setItem('ayd_user', JSON.stringify(data.user));
    } catch {
      localStorage.removeItem('ayd_token');
      localStorage.removeItem('ayd_user');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email, password, portal) => {
    const { data } = await api.post('/auth/login', { email, password, ...(portal ? { portal } : {}) });
    localStorage.setItem('ayd_token', data.token);
    localStorage.setItem('ayd_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const register = async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    return data;
  };

  const verifyRegistrationOtp = async (email, otp) => {
    const { data } = await api.post('/auth/verify-registration-otp', { email, otp });
    localStorage.setItem('ayd_token', data.token);
    localStorage.setItem('ayd_user', JSON.stringify(data.user));
    setUser(data.user);
    return data.user;
  };

  const resendOtp = async (email, type = 'REGISTER_VERIFY') => {
    const { data } = await api.post('/auth/resend-otp', { email, type });
    return data;
  };

  const forgotPassword = async (email) => {
    const { data } = await api.post('/auth/forgot-password', { email });
    return data;
  };

  const resetPassword = async (email, otp, newPassword) => {
    const { data } = await api.post('/auth/reset-password', { email, otp, newPassword });
    return data;
  };

  const logout = () => {
    localStorage.removeItem('ayd_token');
    localStorage.removeItem('ayd_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        verifyRegistrationOtp,
        resendOtp,
        forgotPassword,
        resetPassword,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
