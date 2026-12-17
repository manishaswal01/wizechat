// frontend/src/components/NotificationManager.jsx
import { useEffect, useRef } from 'react';

export const requestNotificationPermission = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
        try {
            await Notification.requestPermission();
        } catch {
            /* ignore */
        }
    }
};

export const showNotification = (title, body, data = {}) => {
    if ('Notification' in window && Notification.permission === 'granted') {
        const notif = new Notification(title, {
            body,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            requireInteraction: false,
            silent: false,
            data
        });

        notif.onclick = () => {
            window.focus();
            window.dispatchEvent(new CustomEvent('openChatFromNotification', { detail: data }));
            notif.close();
        };

        setTimeout(() => notif.close(), 5000);
        return notif;
    }
    return null;
};

export default function NotificationManager({ socket, currentUser, rooms, activeRoom, preferences = {}, onNewNotification }) {
    const audioRef = useRef(null);

    useEffect(() => {
        requestNotificationPermission();

        const unlockAudio = () => {
            if (!audioRef.current && typeof AudioContext !== 'undefined') {
                audioRef.current = new AudioContext();
            }
            if (audioRef.current?.state === 'suspended') {
                audioRef.current.resume().catch(() => {});
            }
        };

        window.addEventListener('click', unlockAudio);
        return () => window.removeEventListener('click', unlockAudio);
    }, []);

    const playSound = () => {
        if (preferences.notification_sound === false) return;
        try {
            const ctx = audioRef.current || new AudioContext();
            const oscillator = ctx.createOscillator();
            const gainNode = ctx.createGain();
            oscillator.connect(gainNode);
            gainNode.connect(ctx.destination);
            oscillator.frequency.setValueAtTime(880, ctx.currentTime);
            oscillator.frequency.setValueAtTime(660, ctx.currentTime + 0.1);
            gainNode.gain.setValueAtTime(0.25, ctx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
            oscillator.start(ctx.currentTime);
            oscillator.stop(ctx.currentTime + 0.4);
        } catch {
            /* ignore */
        }
    };

    useEffect(() => {
        if (!socket) return;

        const handleNewMessage = (msg) => {
            if (msg.sender_id === currentUser.id) return;
            if (Number(msg.room_id) === Number(activeRoom) && document.hasFocus()) return;

            const room = rooms.find((r) => r.id === Number(msg.room_id));
            const isDM = room && !room.is_group;

            if (isDM && preferences.notify_private_messages === false) return;
            if (!isDM && preferences.notify_group_messages === false) return;

            const roomName = room?.name || 'WizeChat';
            const senderName = msg.username || 'Someone';
            const title = isDM ? `New message from ${senderName}` : `#${roomName} — ${senderName}`;
            const plainText = (msg.message_text || '').replace(/<[^>]+>/g, '');
            const body = plainText
                ? plainText.length > 60 ? plainText.slice(0, 60) + '...' : plainText
                : 'Sent an attachment';

            playSound();
            showNotification(title, body, { room_id: msg.room_id });
        };

        const handleSystemNotif = (notif) => {
            if (onNewNotification) onNewNotification(notif);
            playSound();
            showNotification(notif.title || 'WizeChat Alert', notif.body || '', { room_id: notif.room_id });
        };

        socket.on('receive_message', handleNewMessage);
        socket.on('new_notification', handleSystemNotif);

        return () => {
            socket.off('receive_message', handleNewMessage);
            socket.off('new_notification', handleSystemNotif);
        };
    }, [socket, activeRoom, currentUser, rooms, preferences, onNewNotification]);

    return null;
}