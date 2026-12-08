import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, parseToken, STORAGE_KEYS } from '../api/api';
import { queryClient } from '../api/queryClient';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [me, setMe] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    let active = true;
    api('/me').then((data) => { if (active) setMe(data); }).catch(() => { if (active) setMe(null); });
    return () => { active = false; };
  }, [token]);
  // after setting their own password at first login (mustChangePassword goes false)
  const refreshMe = async () => setMe(await api('/me'));

  useEffect(() => {
    (async () => {
      try {
        const savedToken = await AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
        if (savedToken) {
          const parsed = parseToken(savedToken);
          // Check expiration
          if (parsed && parsed.exp && parsed.exp * 1000 > Date.now()) {
            setToken(savedToken);
            setUser(parsed);
          } else {
            await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN);
          }
        }
      } catch (err) {
        console.warn('Error reading stored token', err);
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const login = async (phone, password) => {
    const data = await api('/auth/login', {
      method: 'POST',
      body: { phone, password },
    });
    if (data?.token) {
      await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, data.token);
      setToken(data.token);
      setUser(parseToken(data.token));
      return data;
    }
    throw new Error(data?.error || 'Login failed');
  };

  // No sign-up here: accounts are made by the platform admin (owners) or the owner (staff)

  const logout = async () => {
    queryClient.clear(); // the next person must not see this one's cached data
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN);
      await AsyncStorage.removeItem(STORAGE_KEYS.BIZ_ID);
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ token, user, me: token ? me : null, isLoading, login, logout, refreshMe, userId: user?.userId }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

