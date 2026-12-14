import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';

const NotificationContext = createContext(null);

export const NotificationProvider = ({ children }) => {
  const { token } = useAuth();
  const { socket, connected } = useSocket();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState([]);
  const notificationIds = useRef(new Set());
  const realtimeIds = useRef(new Set());
  const notificationsRef = useRef(notifications);
  const toastIds = useRef(new Set());
  const fetchGeneration = useRef(0);
  const mutationVersion = useRef(0);
  const pendingReads = useRef(new Set());

  const enqueueToast = useCallback((toast) => {
    if (!toast?.id || toastIds.current.has(toast.id)) return;
    toastIds.current.add(toast.id);
    setToasts((current) => [...current, toast].slice(-30));
  }, []);
  const dismissToast = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => { notificationsRef.current = notifications; }, [notifications]);

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    const generation = ++fetchGeneration.current;
    setLoading(true);
    try {
      let data;
      let versionAtRequest = mutationVersion.current;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await api.get('/notifications', { params: { limit: 100 } });
        data = response.data;
        if (generation !== fetchGeneration.current) return;
        if (versionAtRequest === mutationVersion.current || attempt === 1) break;
        versionAtRequest = mutationVersion.current;
      }
      if (generation !== fetchGeneration.current) return;
      const result = data?.data || {};
      const fetched = result.notifications || [];
      const fetchedIds = new Set(fetched.map((item) => item._id));
      notificationIds.current = new Set([...notificationIds.current, ...fetchedIds]);
      const missedDuringFetch = notificationsRef.current.filter((item) => realtimeIds.current.has(item._id) && !fetchedIds.has(item._id));
      const merged = [...missedDuringFetch, ...fetched];
      notificationsRef.current = merged;
      setNotifications(merged);
      const serverUnreadCount = Number(result.unreadCount);
      const unreadFromSnapshot = Number.isFinite(serverUnreadCount) ? serverUnreadCount : fetched.filter((item) => !item.isRead).length;
      setUnreadCount(unreadFromSnapshot + missedDuringFetch.filter((item) => !item.isRead).length);
      setError('');
    } catch (requestError) {
      if (generation === fetchGeneration.current) setError(requestError.response?.data?.message || 'Unable to load notifications.');
    } finally {
      if (generation === fetchGeneration.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      setNotifications([]);
      notificationsRef.current = [];
      setUnreadCount(0);
      fetchGeneration.current += 1;
      mutationVersion.current += 1;
      notificationIds.current.clear();
      realtimeIds.current.clear();
      toastIds.current.clear();
      setToasts([]);
      setError('');
      return;
    }
    void loadNotifications();
  }, [token, loadNotifications]);

  useEffect(() => {
    if (!socket) return undefined;
    const receiveNotification = (notification) => {
      if (!notification?._id) return;
      if (notificationIds.current.has(notification._id)) return;
      mutationVersion.current += 1;
      notificationIds.current.add(notification._id);
      realtimeIds.current.add(notification._id);
      setNotifications((current) => {
        const next = [notification, ...current].slice(0, 100);
        notificationsRef.current = next;
        return next;
      });
      if (!notification.isRead) {
        setUnreadCount((count) => count + 1);
      }
      enqueueToast({ id: `notification:${notification._id}`, kind: 'notification', notificationId: notification._id, type: notification.type, title: notification.title, message: notification.message, createdAt: notification.createdAt, bookingId: notification.bookingId });
    };
    socket.on('notification:new', receiveNotification);
    return () => socket.off('notification:new', receiveNotification);
  }, [socket, enqueueToast]);

  useEffect(() => {
    if (connected) void loadNotifications();
  }, [connected, loadNotifications]);

  useEffect(() => {
    if (!socket) return undefined;
    const refreshAfterMessagesRead = () => { mutationVersion.current += 1; void loadNotifications(); };
    socket.on('messages:read', refreshAfterMessagesRead);
    return () => socket.off('messages:read', refreshAfterMessagesRead);
  }, [socket, loadNotifications]);

  const markNotificationRead = useCallback(async (notificationId) => {
    if (pendingReads.current.has(notificationId)) return notificationsRef.current.find((item) => item._id === notificationId);
    pendingReads.current.add(notificationId);
    const versionAtRequest = mutationVersion.current;
    try {
      const { data } = await api.patch(`/notifications/${notificationId}/read`);
      const updated = data?.data?.notification;
      if (!updated) throw new Error('The server did not return the updated notification.');
      const wasUnread = notificationsRef.current.find((item) => item._id === notificationId)?.isRead === false;
      const next = notificationsRef.current.map((item) => item._id === notificationId ? updated : item);
      notificationsRef.current = next;
      setNotifications(next);
      realtimeIds.current.delete(notificationId);
      mutationVersion.current += 1;
      setUnreadCount(Number.isFinite(data?.data?.unreadCount) ? data.data.unreadCount : (count) => Math.max(0, count - Number(wasUnread)));
      setError('');
      if (data?.data?.changed === false || versionAtRequest !== mutationVersion.current - 1) void loadNotifications();
      return updated;
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to update this notification.');
      throw requestError;
    } finally { pendingReads.current.delete(notificationId); }
  }, [loadNotifications]);

  const markAllNotificationsRead = useCallback(async () => {
    try {
      const { data } = await api.patch('/notifications/read-all');
      mutationVersion.current += 1;
      const next = notificationsRef.current.map((item) => ({ ...item, isRead: true }));
      notificationsRef.current = next;
      setNotifications(next);
      setUnreadCount(Number.isFinite(data?.data?.unreadCount) ? data.data.unreadCount : 0);
      await loadNotifications();
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to update notifications.');
      throw requestError;
    }
  }, [loadNotifications]);

  const value = useMemo(() => ({
    notifications,
    toasts,
    dismissToast,
    unreadCount,
    loading,
    error,
    loadNotifications,
    markNotificationRead,
    markAllNotificationsRead
  }), [notifications, toasts, dismissToast, unreadCount, loading, error, loadNotifications, markNotificationRead, markAllNotificationsRead]);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotifications must be used within NotificationProvider.');
  return context;
};
