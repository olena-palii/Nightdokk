import type { BoardChatMessage } from '@/domain/types';
import type { FloatingChatMessage } from '@/ui';
import { createSlice } from './createSlice';

export interface ChatsStore {
  boardChatThreads: Record<string, BoardChatMessage[]>;
  unreadBoardChatCounts: Record<string, number>;
  appendBoardChat: (threadKey: string, userText: string, assistantText: string) => void;
  markBoardChatRead: (threadKey: string) => void;
  managerChatThreads: Record<string, readonly FloatingChatMessage[]>;
  appendManagerChat: (threadKey: string, messages: readonly FloatingChatMessage[]) => void;
}

export const [useChatsStore, provideChats] = createSlice<ChatsStore>('chats');
