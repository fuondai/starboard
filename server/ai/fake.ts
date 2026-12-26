// Simulated AI for automated tests only. Active solely with STARBOARD_PROVIDER=fake, and the app shows a banner.
import { uiLang, withOriginal, type Lang } from '../../shared/languages';
import type { ProposedLink } from '../../shared/links';
import type { LiveConnection, LiveHandlers, LiveOptions, Provider } from './types';

const SENTENCES: [string, string][] = [
  ['Nên khảo sát sinh viên trước.', 'We should interview users first.'],
  ['Mình không nên làm app điện thoại, làm web thôi.', "Let's build a mobile app."],
  ['Hạn nộp là ba giờ rưỡi chiều thứ Bảy.', 'The deadline is 3:30 PM on Saturday.'],
];
const spoken = { vi: 0, en: 0 };
const PAIRS: Record<string, string> = Object.fromEntries(
  SENTENCES.flatMap(([vi, en]) => [[vi, en], [en, vi]]),
);
PAIRS["Let's build a mobile app."] = 'Hãy làm một ứng dụng điện thoại.';
PAIRS['Mình không nên làm app điện thoại, làm web thôi.'] = 'We should not build a phone app, only a website.';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const isVietnamese = (text: string) => /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i.test(text);

const more = (text: string, langs: Lang[]) => Object.fromEntries(langs.map((lang) => [lang, `[${lang.toUpperCase()}] ${text}`]));

const both = (en: string, vi: string) => ({ en, vi });

/** First a quiz tomorrow; once that card is on the board, the same quiz moved by a day. */
function soloCards(prompt: string) {
  const days = [...prompt.matchAll(/\d{4}-\d\d-\d\d/g)].map((m) => m[0]);
  const again = prompt.includes('"number":1');
  return {
    heard: again ? 'Quiz dời sang ngày kia, ba giờ chiều nhé.' : 'Ngày mai hai giờ chiều có quiz chương năm ở phòng C201.',
    cards: [{
      original: again ? 'Quiz dời sang ngày kia, ba giờ chiều nhé.' : 'Ngày mai hai giờ chiều có quiz chương năm ở phòng C201.',
      en: 'There is a quiz on chapter five.', vi: 'Có bài quiz chương năm.', important: true, urgent: false,
      action: again ? both('', '') : both('Review chapter five for the quiz', 'Ôn chương năm để làm quiz'),
      when: again ? both('the day after tomorrow at 3 PM', 'ngày kia, 3 giờ chiều') : both('tomorrow at 2 PM', 'ngày mai, 2 giờ chiều'),
      where: again ? '' : 'C201', start: again ? `${days[2]}T15:00` : `${days[1]}T14:00`, sameAs: again ? 1 : 0,
    }],
  };
}

const SOLO_BOARD = {
  title: both('Chapter five: sorting', 'Chương năm: sắp xếp'),
  sections: [
    { heading: both('To do', 'Việc cần làm'), points: [both('Review chapter five for the quiz in C201', 'Ôn chương năm để làm quiz ở phòng C201')] },
    { heading: both('Key ideas', 'Ý chính'), points: [both('Merge sort always takes n log n time', 'Merge sort luôn chạy trong n log n'), both('It needs extra memory', 'Nó cần thêm bộ nhớ')] },
  ],
  diagram: 'steps', diagramTitle: both('How merge sort works', 'Merge sort hoạt động thế nào'), unit: '',
  items: [both('Split the list in half', 'Chia đôi danh sách'), both('Sort each half', 'Sắp xếp từng nửa'), both('Merge the halves', 'Trộn hai nửa lại')].map((label) => ({ label, note: null, value: 0, parent: 0 })),
};

export class FakeProvider implements Provider {
  readonly mode = 'fake' as const;

  openLive(options: LiveOptions, handlers: LiveHandlers): LiveConnection {
    let sentence = '';
    let chunks = 0;
    let closed = false;
    return {
      ready: wait(30),
      startActivity: () => {
        const list = SENTENCES.map((pair) => pair[options.lang === 'vi' ? 0 : 1]);
        sentence = list[spoken[uiLang(options.lang)]++ % list.length];
        chunks = 0;
      },
      sendAudio: () => {
        chunks++;
        const words = sentence.split(' ');
        if (!closed && chunks % 3 === 0) handlers.onInterim(words.slice(0, Math.min(words.length, chunks / 3 + 1)).join(' '));
      },
      endActivity: () => {
        void wait(120).then(() => {
          if (closed) return;
          handlers.onFinal(sentence, true);
          handlers.onTurnComplete();
        });
      },
      close: () => {
        closed = true;
      },
    };
  }

  async transcribe(_wav: Uint8Array, options: LiveOptions) {
    return SENTENCES[0][options.lang === 'vi' ? 0 : 1];
  }

  idea: Provider['idea'] = async ({ text, langs }) => {
    await wait(400);
    const sourceLang: Lang = /[а-я]/i.test(text) ? 'kk' : isVietnamese(text) ? 'vi' : 'en';
    const named = (lang: string) => (PAIRS[text] ?? `[${lang.toUpperCase()}] ${text}`);
    const title = (value: string) => value.replace(/[.!?]$/, '').split(' ').slice(0, 6).join(' ');
    const texts = withOriginal({ textVi: named('vi'), textEn: named('en'), more: more(text, langs) }, sourceLang, text);
    return { sourceLang, texts, title: { textVi: title(texts.textVi), textEn: title(texts.textEn), more: {} },
      tone: { rude: text.match(/noob|gà mờ/gi) ?? [], attack: /you are useless|vô dụng/i.test(text) } };
  };

  place: Provider['place'] = async (card, others, topics) => {
    await wait(250);
    const found: ProposedLink[] = [];
    for (const other of others) {
      const both = `${card.textEn} | ${other.textEn}`.toLowerCase();
      if (card.textEn === other.textEn) found.push({ targetId: other.id, type: 'same' as const, confidence: 0.95 });
      else if (both.includes('mobile app') && both.includes('not build a phone app'))
        found.push({ targetId: other.id, type: 'conflict' as const, confidence: 0.9 });
    }
    const extended = /photo|ảnh/i.test(card.textEn) && others.find((o) => /website/i.test(o.textEn));
    if (extended) found.push({ targetId: extended.id, type: 'builds' as const, confidence: 0.9 });
    const linked = others.find((o) => o.id === found[0]?.targetId)?.topicId ?? null;
    const [titleVi, titleEn] = /survey|interview/i.test(card.textEn) ? ['Tìm hiểu người dùng', 'User research']
      : /app|website/i.test(card.textEn) ? ['App hay web', 'App or website'] : ['Việc khác', 'Other matters'];
    return { topicId: linked ?? topics.find((t) => t.title.textEn === titleEn)?.id ?? null, titleVi, titleEn, links: found,
      question: /which day|ngày nào/i.test(card.textEn), choices: /which day|ngày nào/i.test(card.textEn) ? [{ textVi: 'Thứ Hai', textEn: 'Monday', more: {} }, { textVi: 'Thứ Ba', textEn: 'Tuesday', more: {} }] : [],
      important: /nhớ|deadline/i.test(card.textVi), urgent: /gấp|urgent/i.test(card.textVi),
      start: /deadline/i.test(card.textVi) ? '2027-01-08T17:00' : '', googleQuery: card.textEn, lookups: [], place: /phòng họp/i.test(card.textVi) ? 'phòng họp gần VinUni' : '' };
  };

  search: Provider['search'] = async () => [];

  translate: Provider['translate'] = async (texts, langs) => {
    await wait(200);
    return texts.map((text) => more(text, langs));
  };

  structured: Provider['structured'] = async (kind, _system, parts, schema) => {
    await wait(300);
    const prompt = parts[0].text ?? '';
    return schema.parse(kind === 'soloBoard' ? SOLO_BOARD : soloCards(prompt));
  };

  summary: Provider['summary'] = async ({ entries, links }) => {
    await wait(400);
    const first = entries[0];
    return {
      overview: { textVi: `Nhóm đã nêu ${entries.length} ý.`, textEn: `The team shared ${entries.length} ideas.`, more: {} },
      ideas: entries.map(({ id, kind, textVi, textEn }) => ({
        id, textVi, textEn, more: {}, relation: 'builds' as const,
        parentId: links.find((l) => l.b === id)?.a ?? (kind === 'chat' ? first.id : null),
      })),
      proposals: [{ textVi: first.textVi, textEn: first.textEn, more: {}, sourceIds: [first.id] }],
      disagreements: [],
      tasks: [{ textVi: 'Chuẩn bị khảo sát', textEn: 'Prepare the survey', more: {}, sourceIds: [first.id], owner: null, deadline: null }],
    };
  };
}
