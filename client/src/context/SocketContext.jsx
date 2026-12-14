import { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export const SocketProvider = ({ children }) => {
  const { token } = useAuth();
  const [socket, setSocket]       = useState(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    if (!token) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocket(null);
      setConnected(false);
      return undefined;
    }

    const socketUrl = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
    // Send JWT on handshake so the server can auto-join the user to their private room

    const newSocket = io(socketUrl, {
      withCredentials: true,
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10000,
      auth: { token }           // <── verified server-side in socketHandler.js
    });

    socketRef.current = newSocket;
    setSocket(newSocket);

    const onConnect = () => {
      console.log('[Socket] Connected, ID:', newSocket.id);
      setConnected(true);
    };

    const onDisconnect = (reason) => {
      console.log('[Socket] Disconnected:', reason);
      setConnected(false);
    };

    const onConnectError = (err) => {
      console.warn('[Socket] Connection error:', err.message);
      setConnected(false);
    };

    newSocket.on('connect', onConnect);
    newSocket.on('disconnect', onDisconnect);
    newSocket.on('connect_error', onConnectError);

    return () => {
      newSocket.off('connect', onConnect);
      newSocket.off('disconnect', onDisconnect);
      newSocket.off('connect_error', onConnectError);
      newSocket.disconnect();
      if (socketRef.current === newSocket) socketRef.current = null;
    };
  }, [token]); // Reconnect with the active JWT as login/logout changes.

  // ── Booking room helpers ────────────────────────────────────
  const joinBookingRoom = useCallback((bookingId) => {
    if (socketRef.current && bookingId) {
      socketRef.current.emit('join_booking', bookingId);
    }
  }, []);

  const leaveBookingRoom = useCallback((bookingId) => {
    if (socketRef.current && bookingId) {
      socketRef.current.emit('leave_booking', bookingId);
    }
  }, []);

  return (
    <SocketContext.Provider value={{ socket, connected, joinBookingRoom, leaveBookingRoom }}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => useContext(SocketContext);
