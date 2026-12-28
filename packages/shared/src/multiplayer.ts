// Задел под будущий мультиплеер: только типы и интерфейсы сервисов, без реализации.
// Этап A фиксирует контракты; реальные сервер, чат, PvP, кооп и торговля не реализуются.
import type { BattleState, GameState, InventoryItem, PlayerAction } from './types';

export interface Account {
  id: string;
  login: string;
  displayName: string;
  createdAt: number;
}

export type MarketListingStatus = 'active' | 'sold' | 'cancelled';

export interface MarketListing {
  id: string;
  sellerId: string;
  item: InventoryItem;
  price: number;
  /** Валюта — крышки. */
  currency: 'caps';
  status: MarketListingStatus;
  createdAt: number;
}

export interface TradeOffer {
  caps: number;
  itemUids: string[];
}

export type TradeStatus = 'proposed' | 'accepted' | 'declined' | 'cancelled';

export interface Trade {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  fromOffer: TradeOffer;
  toOffer: TradeOffer;
  status: TradeStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  authorId: string;
  text: string;
  sentAt: number;
}

export type PvpMatchStatus = 'searching' | 'ongoing' | 'finished';

export interface PvpMatch {
  id: string;
  playerA: string;
  playerB: string | null;
  status: PvpMatchStatus;
  turn: number;
  battle: BattleState | null;
  createdAt: number;
  winnerId?: string;
}

export interface DungeonRun {
  id: string;
  accountId: string;
  dungeonId: string;
  seed: number;
  floor: number;
  roomIndex: number;
  resolved: string[];
  startedAt: number;
}

export type PartyStatus = 'gathering' | 'in-run' | 'closed';

export interface Party {
  id: string;
  leaderId: string;
  memberIds: string[];
  dungeonId: string | null;
  status: PartyStatus;
  createdAt: number;
}

export type FriendStatus = 'pending' | 'accepted' | 'blocked';

export interface FriendRelation {
  accountId: string;
  friendId: string;
  status: FriendStatus;
  createdAt: number;
}

/** Снимок состояния игрока для передачи на сервер (задел под синхронизацию). */
export interface PlayerSnapshot {
  accountId: string;
  state: GameState;
  updatedAt: number;
}

/** Универсальный запрос к сервисам; конкретные методы описаны в интерфейсах сервисов. */
export interface ServiceRequestMeta {
  requestId?: string;
}

// ---------- Интерфейсы сервисов (реализации — заглушки в клиенте) ----------

export interface ChatService {
  getMessages(channelId: string, limit?: number): Promise<ChatMessage[]>;
  sendMessage(channelId: string, text: string): Promise<ChatMessage>;
  /** Возвращает функцию отписки. */
  subscribe(channelId: string, onMessage: (message: ChatMessage) => void): () => void;
}

export interface MarketQuery {
  itemName?: string;
  sellerId?: string;
  limit?: number;
}

export interface CreateListingInput {
  sellerId: string;
  item: InventoryItem;
  price: number;
}

export interface MarketService {
  listListings(query?: MarketQuery): Promise<MarketListing[]>;
  createListing(input: CreateListingInput): Promise<MarketListing>;
  cancelListing(listingId: string, accountId: string): Promise<void>;
  buyListing(listingId: string, buyerId: string): Promise<Trade>;
}

export interface TradeService {
  proposeTrade(fromAccountId: string, toAccountId: string, fromOffer: TradeOffer, toOffer: TradeOffer): Promise<Trade>;
  acceptTrade(tradeId: string, accountId: string): Promise<Trade>;
  declineTrade(tradeId: string, accountId: string): Promise<Trade>;
  getTrade(tradeId: string): Promise<Trade | null>;
}

export interface PvpService {
  findMatch(accountId: string): Promise<PvpMatch>;
  getMatch(matchId: string): Promise<PvpMatch | null>;
  submitAction(matchId: string, accountId: string, action: PlayerAction): Promise<PvpMatch>;
  concede(matchId: string, accountId: string): Promise<void>;
}

export interface PartyService {
  createParty(leaderId: string, dungeonId: string): Promise<Party>;
  joinParty(partyId: string, accountId: string): Promise<Party>;
  leaveParty(partyId: string, accountId: string): Promise<void>;
  getParty(partyId: string): Promise<Party | null>;
}
