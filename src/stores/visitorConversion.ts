import { create } from 'zustand';
import type { Member } from '../types/ragnos';

export type VisitorConversion = {
  id: string;
  nameEn: string;
  nameAr: string;
  phone: string;
  dob?: string;
  address?: string;
  savedMember?: Member;
  link(member: Member): Promise<void>;
};

export const useVisitorConversion = create<{
  pending?: VisitorConversion;
  setPending: (pending?: VisitorConversion) => void;
}>((set) => ({ setPending: (pending) => set({ pending }) }));
