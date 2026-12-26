// Every message a browser may send is described here and validated by the server.
import { z } from 'zod';
import { LANGS } from './languages';
import type { Card, Lang, Link, Message, Participant, Poll, ProviderMode, RoomSnapshot, SpeechState, Summary, Topic, TurnOutcome, VoiceMode, VoiceTransportKind } from './types';

const lang = z.enum(LANGS);
const country = z.string().regex(/^([a-z]{2})?$/).default('');
const name = z.string().trim().min(1).max(40);
const text = z.string().trim().min(1).max(1000);
const id = z.string().min(1).max(80);

export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('create'), name, lang, country, terms: z.array(z.string().trim().min(1).max(60)).max(100), voiceMode: z.enum(['same_room', 'remote']) }),
  z.object({ type: z.literal('join'), roomId: z.string().max(200), name, lang, country }),
  z.object({ type: z.literal('resume'), roomId: z.string().max(200), token: id }),
  z.object({ type: z.literal('watch'), roomId: z.string().max(200) }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('mic'), enabled: z.boolean() }),
  z.object({ type: z.literal('ptt_start'), turnId: id }),
  z.object({ type: z.literal('ptt_end'), turnId: id }),
  /** Drops what was said, before it becomes a card. */
  z.object({ type: z.literal('ptt_cancel'), turnId: id }),
  z.object({ type: z.literal('text_card'), text }),
  z.object({ type: z.literal('edit_card'), cardId: id, text }),
  z.object({ type: z.literal('delete_card'), cardId: id }),
  z.object({ type: z.literal('retry_card'), cardId: id }),
  z.object({ type: z.literal('move_card'), cardId: id, /** null opens a new topic. */ topicId: id.nullable() }),
  z.object({ type: z.literal('set_marks'), cardId: id, important: z.boolean(), urgent: z.boolean() }),
  /** Voting on an idea: a card or a chat message. null takes the vote back. */
  z.object({ type: z.literal('vote'), id, choice: z.enum(['yes', 'no']).nullable() }),
  z.object({ type: z.literal('create_poll'), question: z.string().trim().min(1).max(200), options: z.array(z.string().trim().min(1).max(100)).min(2).max(6) }),
  /** A poll the app suggested, about a disagreement (link id) or a question (card id). */
  z.object({ type: z.literal('start_poll'), source: z.string().max(200) }),
  z.object({ type: z.literal('vote_poll'), pollId: id, optionId: id.nullable() }),
  z.object({ type: z.literal('close_poll'), pollId: id }),
  z.object({ type: z.literal('attach_link'), cardId: id, /** One of the suggestions, or any pasted address. */ url: z.url({ protocol: /^https?$/ }).max(2000) }),
  z.object({ type: z.literal('attach_image'), cardId: id, src: z.string().max(200_000).regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/) }),
  z.object({ type: z.literal('detach'), cardId: id }),
  z.object({ type: z.literal('remove_link'), linkId: z.string().max(200) }),
  /** Cuts an idea of the tree loose from its parent. */
  z.object({ type: z.literal('unlink_idea'), id }),
  z.object({ type: z.literal('chat'), text }),
  z.object({ type: z.literal('edit_message'), messageId: id, text }),
  z.object({ type: z.literal('delete_message'), messageId: id }),
  z.object({ type: z.literal('retry_message'), messageId: id }),
  z.object({ type: z.literal('hand'), raised: z.boolean() }),
  z.object({ type: z.literal('voice_mode'), mode: z.enum(['same_room', 'remote']) }),
  z.object({ type: z.literal('set_lang'), lang }),
  z.object({ type: z.literal('set_country'), country }),
  z.object({ type: z.literal('voice_token') }),
  z.object({ type: z.literal('voice_failed') }),
  z.object({ type: z.literal('summary') }),
  z.object({
    type: z.literal('signal'),
    to: id,
    data: z.object({
      description: z.object({ type: z.enum(['offer', 'answer', 'pranswer', 'rollback']), sdp: z.string().max(100000).optional() }).optional(),
      candidate: z
        .object({
          candidate: z.string().max(2000).optional(),
          sdpMid: z.string().max(100).nullable().optional(),
          sdpMLineIndex: z.number().int().nullable().optional(),
          usernameFragment: z.string().max(300).nullable().optional(),
        })
        .optional(),
    }),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessage>;
export type SignalData = Extract<ClientMessage, { type: 'signal' }>['data'];
export type JoinError = 'room_not_found' | 'room_full' | 'bad_input' | 'server_busy';

export type ServerMessage =
  | { type: 'welcome'; you: string | null; token: string | null; provider: ProviderMode; storageOk: boolean; room: RoomSnapshot }
  | { type: 'storage'; ok: boolean }
  | { type: 'voice_token'; url: string; token: string }
  | { type: 'voice_transport'; transport: VoiceTransportKind; failed: boolean }
  | { type: 'join_error'; code: JoinError }
  | { type: 'resume_failed' }
  | { type: 'replaced' }
  | { type: 'left' }
  | { type: 'pong' }
  | { type: 'participants'; participants: Participant[] }
  | { type: 'voice_mode'; mode: VoiceMode }
  | { type: 'card'; card: Card }
  | { type: 'removed'; id: string }
  | { type: 'topics'; topics: Topic[] }
  | { type: 'links'; links: Link[] }
  | { type: 'message'; message: Message }
  | { type: 'polls'; polls: Poll[] }
  | { type: 'summary'; summary: Summary }
  | { type: 'caption'; participantId: string; turnId: string; text: string }
  | { type: 'turn'; turnId: string; outcome: TurnOutcome }
  | { type: 'speech'; state: SpeechState }
  | { type: 'signal'; from: string; fromSeq: number; toSeq: number; data: SignalData };

export type { Lang };
