// Заглушки сервисов будущего мультиплеера. Все методы бросают NotImplementedError.
// Реальные чат, рынок, обмен, PvP и отряды на этапе A не реализуются.
import { NotImplementedError } from '@urba/shared';
import type {
  ChatMessage,
  ChatService,
  CreateListingInput,
  FriendRelation,
  MarketListing,
  MarketQuery,
  MarketService,
  Party,
  PartyService,
  PlayerAction,
  PvpMatch,
  PvpService,
  Trade,
  TradeOffer,
  TradeService,
} from '@urba/shared';

function notImplemented(feature: string): never {
  throw new NotImplementedError(feature);
}

export class StubChatService implements ChatService {
  getMessages(_channelId: string, _limit?: number): Promise<ChatMessage[]> {
    void _channelId;
    void _limit;
    return notImplemented('ChatService.getMessages');
  }
  sendMessage(_channelId: string, _text: string): Promise<ChatMessage> {
    void _channelId;
    void _text;
    return notImplemented('ChatService.sendMessage');
  }
  subscribe(_channelId: string, _onMessage: (message: ChatMessage) => void): () => void {
    void _channelId;
    void _onMessage;
    return notImplemented('ChatService.subscribe');
  }
}

export class StubMarketService implements MarketService {
  listListings(_query?: MarketQuery): Promise<MarketListing[]> {
    void _query;
    return notImplemented('MarketService.listListings');
  }
  createListing(_input: CreateListingInput): Promise<MarketListing> {
    void _input;
    return notImplemented('MarketService.createListing');
  }
  cancelListing(_listingId: string, _accountId: string): Promise<void> {
    void _listingId;
    void _accountId;
    return notImplemented('MarketService.cancelListing');
  }
  buyListing(_listingId: string, _buyerId: string): Promise<Trade> {
    void _listingId;
    void _buyerId;
    return notImplemented('MarketService.buyListing');
  }
}

export class StubTradeService implements TradeService {
  proposeTrade(
    _fromAccountId: string,
    _toAccountId: string,
    _fromOffer: TradeOffer,
    _toOffer: TradeOffer,
  ): Promise<Trade> {
    void _fromAccountId;
    void _toAccountId;
    void _fromOffer;
    void _toOffer;
    return notImplemented('TradeService.proposeTrade');
  }
  acceptTrade(_tradeId: string, _accountId: string): Promise<Trade> {
    void _tradeId;
    void _accountId;
    return notImplemented('TradeService.acceptTrade');
  }
  declineTrade(_tradeId: string, _accountId: string): Promise<Trade> {
    void _tradeId;
    void _accountId;
    return notImplemented('TradeService.declineTrade');
  }
  getTrade(_tradeId: string): Promise<Trade | null> {
    void _tradeId;
    return notImplemented('TradeService.getTrade');
  }
}

export class StubPvpService implements PvpService {
  findMatch(_accountId: string): Promise<PvpMatch> {
    void _accountId;
    return notImplemented('PvpService.findMatch');
  }
  getMatch(_matchId: string): Promise<PvpMatch | null> {
    void _matchId;
    return notImplemented('PvpService.getMatch');
  }
  submitAction(_matchId: string, _accountId: string, _action: PlayerAction): Promise<PvpMatch> {
    void _matchId;
    void _accountId;
    void _action;
    return notImplemented('PvpService.submitAction');
  }
  concede(_matchId: string, _accountId: string): Promise<void> {
    void _matchId;
    void _accountId;
    return notImplemented('PvpService.concede');
  }
}

export class StubPartyService implements PartyService {
  createParty(_leaderId: string, _dungeonId: string): Promise<Party> {
    void _leaderId;
    void _dungeonId;
    return notImplemented('PartyService.createParty');
  }
  joinParty(_partyId: string, _accountId: string): Promise<Party> {
    void _partyId;
    void _accountId;
    return notImplemented('PartyService.joinParty');
  }
  leaveParty(_partyId: string, _accountId: string): Promise<void> {
    void _partyId;
    void _accountId;
    return notImplemented('PartyService.leaveParty');
  }
  getParty(_partyId: string): Promise<Party | null> {
    void _partyId;
    return notImplemented('PartyService.getParty');
  }
}

/** Тип для будущего списка друзей (интерфейс без сервиса на этапе A). */
export type { FriendRelation };

export interface ServiceRegistry {
  chat: ChatService;
  market: MarketService;
  trade: TradeService;
  pvp: PvpService;
  party: PartyService;
}

/** Фабрика заглушек: все сервисы отключены до появления сервера. */
export function createServiceStubs(): ServiceRegistry {
  return {
    chat: new StubChatService(),
    market: new StubMarketService(),
    trade: new StubTradeService(),
    pvp: new StubPvpService(),
    party: new StubPartyService(),
  };
}
