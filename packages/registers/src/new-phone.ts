// Settings › New phone (NOTICE 67; registers/new-phone.v1.json): which choices move to a new phone, and which stay.
import register from '../../../registers/new-phone.v1.json';

export const newPhone = register;
export const MOVES: readonly string[] = register.moves.settings;
