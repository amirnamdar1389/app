export type ChatKind = 'group' | 'private' | 'channel' | 'saved';
export type Chat = { id: string; name: string; avatar: string; kind: ChatKind; preview: string; time: string; unread: number; pinned?: boolean; online?: boolean; members?: number; username?: string; color?: string; muted?: boolean; };
export type Message = { id: string; chatId: string; senderId: string; sender: string; text: string; time: string; kind?: 'text' | 'image' | 'file' | 'voice' | 'video'; attachment?: { name: string; url: string; size?: string; mime?: string }; own?: boolean; read?: boolean; reaction?: string; createdAt?: string; };
export type Member = { id: string; name: string; avatar: string; role?: string; online?: boolean; };
export type Profile = { name: string; username: string; phone: string; bio: string; avatar: string; numericId: string; role: string; };
export type Story = { id: string; name: string; avatar: string; image: string; text: string; color: string; owner?: string; createdAt?: number; };
export type Feature = { id: number; title: string; category: string; status: 'ready' | 'planned'; };
