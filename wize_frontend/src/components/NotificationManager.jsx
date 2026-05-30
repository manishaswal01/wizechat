import { useEffect, useRef } from 'react';

// Browser notification permission maango
export const requestNotificationPermission = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
    }
};

// Notification show karo
export const showNotification = (title, body, data = {}) => {
    if ('Notification' in window && Notification.permission === 'granted') {
        const notif = new Notification(title, {
            body,
            icon: '/vite.svg',
            badge: '/vite.svg',
            vibrate: [200, 100, 200],
            requireInteraction: false,
            silent: false,
            data,
        });

        // ✅ CLICK EVENT
        notif.onclick = () => {
            window.focus();

            // custom event fire karo
            window.dispatchEvent(new CustomEvent('openChatFromNotification', {
                detail: data
            }));

            notif.close();
        };

        setTimeout(() => notif.close(), 5000);

        return notif;
    }
};

export default function NotificationManager({ socket, currentUser, rooms, activeRoom }) {
    const audioRef = useRef(null);

    useEffect(() => {
    requestNotificationPermission();

    const unlockAudio = () => {
        if (!audioRef.current) {
            audioRef.current = new AudioContext();
        }

        if (audioRef.current.state === 'suspended') {
            audioRef.current.resume();
        }
    };

    window.addEventListener('click', unlockAudio);

    return () => window.removeEventListener('click', unlockAudio);
}, []);

    const playSound = () => {
        try {
            const ctx = audioRef.current || new AudioContext();
            const oscillator = ctx.createOscillator();
            const gainNode = ctx.createGain();
            oscillator.connect(gainNode);
            gainNode.connect(ctx.destination);
            oscillator.frequency.setValueAtTime(880, ctx.currentTime);
            oscillator.frequency.setValueAtTime(660, ctx.currentTime + 0.1);
            gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
            oscillator.start(ctx.currentTime);
            oscillator.stop(ctx.currentTime + 0.4);
        } catch (e) { }
    };

    useEffect(() => {
        if (!socket) return;

        const handleNewMessage = (msg) => {
            // Agar same room mein hai aur window focused hai — no notification
            //if (Number(msg.room_id) === Number(activeRoom) && document.hasFocus()) return;
            // Apna message — no notification
            if (msg.sender_id === currentUser.id) return;

            const room = rooms.find(r => r.id === Number(msg.room_id));
            const roomName = room?.name || 'WizeChat';
            const isDM = room && !room.is_group;
            const senderName = msg.username || 'Someone';

            const title = isDM
                ? `💬 New message from ${senderName}`
                : `#${roomName} — ${senderName}`;

            const body = msg.message_text
                ? (msg.message_text.length > 60
                    ? msg.message_text.slice(0, 60) + '...'
                    : msg.message_text)
                : '📎 Sent an attachment';

            playSound();
            showNotification(title, body, {
            room_id: msg.room_id
            });
        };

        socket.on('receive_message', handleNewMessage);
        return () => socket.off('receive_message', handleNewMessage);
    }, [socket, activeRoom, currentUser, rooms]);

    return null; // No UI — sirf background worker
}