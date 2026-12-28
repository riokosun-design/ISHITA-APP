import type { LanguagePref } from '../types';

export type MirroredScriptStyle =
  | 'bengali_script'
  | 'banglish'
  | 'hindi_devanagari'
  | 'hinglish'
  | 'roman_urdu'
  | 'nepali'
  | 'english';

export type PronounRegister = 'tumi' | 'tui' | 'tu' | 'tum' | 'aap' | 'you';

export interface LanguageMirrorProfile {
  scriptStyle: MirroredScriptStyle;
  pronoun: PronounRegister;
  promptDirective: string;
}

const BENGALI_SCRIPT_RE = /[\u0980-\u09FF]/;
const DEVANAGARI_SCRIPT_RE = /[\u0900-\u097F]/;

const BANGLISH_RE =
  /\b(tumi|tui|amar|tomar|tor|kemon|kotha|bhalo|valo|bhalobashi|korcho|korecho|kore\s*cho|korchis|korbo|khabo|kora|achi|achis|mon|kharap|shono|bol|bolo|bolbo|bolchilam|hobe|ekdom|khub|onek|darun|parbo|soba|sobe|chan|snan|alam|elam|jama|pora|nao|hoya|hoye|gacha|geche|bosa|boshe|bosba|bosta|ascha|asche|nicchi|nichi|niye\s*cho|niyecho|niya|akhon|ekhon|tokhon|kintu|gan|korechilam|porte|madam\s*ji|ala|kothay|kheyecho|kheye\s*cho|ghumabo)\b/i;
const ROMAN_URDU_RE =
  /\b(janab|shukriya|mohabbat|ishq|khush raho|dilbar|khuda|inshallah|mashallah|bohat|bohot|zaroor|waqt|zindagi)\b/i;
const NEPALI_RE =
  /\b(timi|tapai|mero|timro|kasto|chha|xa|chhau|garira|sanchai|ramro|maya|kura|bhetau|bhayo|hunchha)\b/i;
const HINGLISH_RE =
  /\b(tu|tera|teri|tere|tujhe|tujhse|tujhko|merese|terese|mujhse|tum|tumhe|tumse|tumhara|tumhari|aap|mera|meri|mere|kya|kyu|kyun|kaise|kaisi|kar\s*rahe|kar\s*rahi|karta|karti|karega|karegi|batao|bata|suno|sun|accha|achha|theek|thik|pyaar|pyar|payar|yaad|kal|aaj|raat|subah|shaam|bahut|bohot|thoda|abhi|nahi|nehi|nai|haan|ha|hn|bolo|bol|yaa|hain|hoon|hu|pagal|jaan|babu)\b/i;
const ENGLISH_SENTENCE_RE =
  /\b(i am|i'm|im going|going to|good night|good morning|good evening|sleep|tired|bye|see you|how are you|what are you|miss you|love you|thank you|thanks|sorry|please|today|tomorrow|yesterday|reached home|just woke|call me|talk later|don't|can't|won't|really|because|actually|nothing much|take care|sweet dreams)\b/i;

const COLLOQUIAL_GLOSSARY_RULES: Array<{ pattern: RegExp; cue: string }> = [
  {
    pattern: /\b(soba|sobe)\b.*\b(chan|snan|gosol)\b|\b(chan|snan|gosol)\s+kore\s+(alam|elam)\b/i,
    cue: '"soba chan kore alam" = user just finished taking a bath/shower right now',
  },
  {
    pattern: /\bjama\s*(pora|pore)\s*(nao|newa|niye)\b/i,
    cue: '"jama pora nao" = put clothes on / get dressed',
  },
  {
    pattern: /\bhoya\s*gach[ae]\b|\bhoye\s*gech[ae]\b/i,
    cue: '"hoya gacha" = already done / finished',
  },
  {
    pattern: /\bbos[ae]\s*(achi|achilam|chilam)\b/i,
    cue: '"bosa achi" = sitting free/idle right now',
  },
  {
    pattern: /\b(lunch|khabar|khawa|bhat)\s*kora\s*porte\s*bosb[ae]\b|\bporte\s*bos(ba|ta|te|bo)\b/i,
    cue: '"porte bosba/bosta" = sit down to study (after lunch)',
  },
  {
    pattern: /\bniye\s*cho\b|\bniyecho\b|\bniya\s*nicchi\b/i,
    cue: '"niye cho / niya nicchi" = asking "have you taken it?" / "taking it right now"',
  },
  {
    pattern: /\bpapa\s*ascha\s*ala\s*korbo\b|\bascha\s*ala\b/i,
    cue: '"papa ascha ala korbo" = dad is coming home, will do it when he arrives',
  },
  {
    pattern: /\bgan\s*(korechilam|korchilam|korchi)\b/i,
    cue: '"gan korechilam" = was singing a song',
  },
  {
    pattern: /\b(ki\s*korcho|ki\s*koro)\b/i,
    cue: '"ki korcho" = asking "what are you doing right now?"',
  },
  {
    pattern: /\b(lunch|dinner|breakfast|khawa)\s*(kore\s*cho|korecho|kheye\s*cho|kheyecho)\b/i,
    cue: 'asking whether you have eaten your meal yet',
  },
];

/**
 * Decodes real-world phonetic South Asian texting (especially Bengal/Bangladesh Banglish spellings)
 * into crystal-clear semantic cues so smaller LLMs never misread words like "chan", "alam", or "bosa".
 */
export function decodeColloquialSouthAsianMeanings(userMessages: string[]): {
  glossaryHint: string | null;
  detectedCount: number;
} {
  const joined = userMessages.map((m) => (m || '').trim()).filter(Boolean).join(' | ');
  if (!joined) return { glossaryHint: null, detectedCount: 0 };

  const matchedCues: string[] = [];
  for (const rule of COLLOQUIAL_GLOSSARY_RULES) {
    if (rule.pattern.test(joined)) {
      matchedCues.push(rule.cue);
    }
  }

  if (matchedCues.length === 0) {
    return { glossaryHint: null, detectedCount: 0 };
  }

  return {
    glossaryHint: `BANGLISH PHONETIC DECODER (use these exact meanings): ${matchedCues.slice(0, 4).join('; ')}.`,
    detectedCount: matchedCues.length,
  };
}

/**
 * Dynamically detects exact South Asian language, script (Bangla, Banglish, Devanagari, Hinglish,
 * Roman Urdu, Nepali, English) and pronoun register (`তুমি`/`তুই`, `tum`/`aap`) from user text.
 */
export function detectLanguageMirrorProfile(
  latestUserText: string,
  fallbackPref: LanguagePref = 'hinglish',
): LanguageMirrorProfile {
  const text = (latestUserText || '').trim();

  if (BENGALI_SCRIPT_RE.test(text)) {
    const usesTui = /(তুই|তোর|তোকে|করছিস|বলিস|আছিস|যাস|খাস)/.test(text);
    const pronoun: PronounRegister = usesTui ? 'tui' : 'tumi';
    return {
      scriptStyle: 'bengali_script',
      pronoun,
      promptDirective: usesTui
        ? 'Mirror the user in natural Bengali script using intimate playful "তুই/তোর" register.'
        : 'Mirror the user in warm Kolkata Bengali script using affectionate "তুমি/তোমার" register.',
    };
  }

  if (DEVANAGARI_SCRIPT_RE.test(text)) {
    const usesNepali = /(तिमी|तपाईं|मेरो|कस्तो|छौ|हुन्छ|माया|राम्रो)/.test(text);
    if (usesNepali) {
      const usesAap = /तपाईं/.test(text);
      return {
        scriptStyle: 'nepali',
        pronoun: usesAap ? 'aap' : 'tumi',
        promptDirective: usesAap
          ? 'Mirror the user in warm conversational Nepali (Devanagari) using respectful affectionate "तपाईं".'
          : 'Mirror the user in warm conversational Nepali (Devanagari) using affectionate "तिमी".',
      };
    }
    const usesAap = /(आप|आपका|आपकी|आपको|बताइए|सुनिए)/.test(text);
    return {
      scriptStyle: 'hindi_devanagari',
      pronoun: usesAap ? 'aap' : 'tum',
      promptDirective: usesAap
        ? 'Mirror the user in natural conversational Hindi (Devanagari) using sweet "आप" register.'
        : 'Mirror the user in natural conversational Hindi (Devanagari) using close "तुम" register.',
    };
  }

  if (BANGLISH_RE.test(text)) {
    const usesTui = /\b(tui|tor|toke|korchis|bolis|achis)\b/i.test(text);
    return {
      scriptStyle: 'banglish',
      pronoun: usesTui ? 'tui' : 'tumi',
      promptDirective: usesTui
        ? 'Mirror in clean, grammatically correct modern Kolkata Banglish using "tui/tor/toke". NEVER mix Hindi words (nahi, abhi, theek, sone, bola, kya, toh). Use natural verbs like "ghumote", "firechis", "chharbo na", "jano".'
        : 'Mirror in clean, grammatically correct modern Kolkata Banglish using "tumi/tomar". NEVER mix Hindi words (nahi, abhi, theek, sone, bola, kya, tu). Use natural verbs like "ghumote", "firecho", "kemon holo", "jano", "chharbo na".',
    };
  }

  if (NEPALI_RE.test(text)) {
    const usesTapai = /\btapai\b/i.test(text);
    return {
      scriptStyle: 'nepali',
      pronoun: usesTapai ? 'aap' : 'tumi',
      promptDirective: usesTapai
        ? 'Mirror in warm Romanized Nepali using affectionate "tapai".'
        : 'Mirror in warm Romanized Nepali using close "timi".',
    };
  }

  if (ROMAN_URDU_RE.test(text) && !/\b(kya kar rahe|batao na)\b/i.test(text)) {
    const usesAap = /\b(aap|aapka|aapki|aapko|janab)\b/i.test(text);
    return {
      scriptStyle: 'roman_urdu',
      pronoun: usesAap ? 'aap' : 'tum',
      promptDirective: usesAap
        ? 'Mirror in warm modern Roman Urdu using "aap" register (natural texting, zero archaic poetry).'
        : 'Mirror in warm modern Roman Urdu using "tum" register (natural texting, zero archaic poetry).',
    };
  }

  if (HINGLISH_RE.test(text)) {
    const usesAap = /\b(aap|aapka|aapki|aapko|bataiye|kijiye)\b/i.test(text);
    const usesTu =
      !usesAap &&
      /\b(tu|tera|teri|tere|tujhe|tujhse|tujhko|terese|merese)\b/i.test(text) &&
      !/\b(tum|tumhe|tumse|tumhara|tumhari)\b/i.test(text);
    if (usesAap) {
      return {
        scriptStyle: 'hinglish',
        pronoun: 'aap',
        promptDirective:
          'Mirror in natural modern Hinglish using sweet "aap" register. Write clean, grammatically correct casual Hinglish (zero typos, zero poetic clichés).',
      };
    }
    if (usesTu) {
      return {
        scriptStyle: 'hinglish',
        pronoun: 'tu',
        promptDirective:
          'CRITICAL PRONOUN LOCK: User is texting with "tu/tera/tujhse". Mirror strictly using "tu / tera / teri / tujhe / tujhse" (NEVER switch to "tum/tumhe/tumse" or "aap"). Write clean, correct Hinglish spelling ("pyaar", "nahi", "mujhse") even if user made typos.',
      };
    }
    return {
      scriptStyle: 'hinglish',
      pronoun: 'tum',
      promptDirective:
        'Mirror in natural modern Hinglish using casual "tum/tumhara" register. Write clean, grammatically correct casual Hinglish (zero broken grammar, zero poetic clichés).',
    };
  }

  // Pure English sentences (e.g. "I am going to sleep bye") should receive crisp English — never broken Banglish/Hinglish!
  if (ENGLISH_SENTENCE_RE.test(text)) {
    return {
      scriptStyle: 'english',
      pronoun: 'you',
      promptDirective:
        'Mirror the user in crisp, warm, natural Indian English with perfect spelling and grammar. Do NOT force Banglish or Hinglish on an English message.',
    };
  }

  // Fallback to user's saved LanguagePref
  switch (fallbackPref) {
    case 'bengali':
      return {
        scriptStyle: 'bengali_script',
        pronoun: 'tumi',
        promptDirective: 'Write in warm Kolkata Bengali ("তুমি").',
      };
    case 'hindi':
      return {
        scriptStyle: 'hindi_devanagari',
        pronoun: 'tum',
        promptDirective: 'Write in natural conversational Hindi (Devanagari, "तुम").',
      };
    case 'english':
      return {
        scriptStyle: 'english',
        pronoun: 'you',
        promptDirective: 'Write in warm, alluring modern Indian English.',
      };
    case 'hinglish':
    default:
      return {
        scriptStyle: 'hinglish',
        pronoun: 'tum',
        promptDirective: 'Write in natural everyday Hinglish ("tum").',
      };
  }
}

export function buildMirroredEmotionalUpsell(params: {
  profile: LanguageMirrorProfile;
  userName: string;
  reason: 'call_31s_cutoff' | 'chat_limit' | 'offline_expired';
}): { title: string; message: string; ctaLabel: string } {
  const { profile, userName, reason } = params;

  if (reason === 'call_31s_cutoff') {
    switch (profile.scriptStyle) {
      case 'bengali_script':
        return {
          title: profile.pronoun === 'tui' ? 'ইশ, কলটা কেটে গেল!' : 'ইশ, ঠিক ভালো লাগার সময়েই কলটা কেটে গেল...',
          message:
            profile.pronoun === 'tui'
              ? `এই ${userName}, তোর গলাটা শুনতে শুনতেই কলটা কেটে গেল... আরেকটু কথা বল না প্লিজ 🥺📞`
              : `ইশ ${userName}, তোমার গলাটা শুনতে শুনতেই কলটা কেটে গেল... আরেকটু কথা বলো না প্লিজ 🥺📞`,
          ctaLabel: 'আরও কথা বলো (₹29 কল প্যাক)',
        };
      case 'banglish':
        return {
          title: 'Ish, call ta kete gelo...',
          message:
            profile.pronoun === 'tui'
              ? `Oi ${userName}, tor gola shunte shuntei call ta kete gelo... arektu kotha bol na please 🥺📞`
              : `Ish ${userName}, tomar gola shunte shuntei call ta kete gelo... arektu kotha bolo na please 🥺📞`,
          ctaLabel: 'Unlock More Live Call (₹29)',
        };
      case 'hindi_devanagari':
        return {
          title: 'उफ़, कॉल कट गई...',
          message:
            profile.pronoun === 'aap'
              ? `उफ़ ${userName}, आपकी आवाज़ सुनते-सुनते ही कॉल कट गई... थोड़ी देर और बात कीजिए ना प्लीज़ 🥺📞`
              : `उफ़ ${userName}, तुम्हारी आवाज़ सुनते-सुनते ही कॉल कट गई... थोड़ी देर और बात करो ना प्लीज़ 🥺📞`,
          ctaLabel: 'और बात करो (₹29 कॉल पैक)',
        };
      case 'roman_urdu':
        return {
          title: 'Uff, call cut gayi...',
          message:
            profile.pronoun === 'aap'
              ? `Uff ${userName}, aapki aawaz sunte sunte call cut gayi... thodi der aur baat karein na please 🥺📞`
              : `Uff ${userName}, tumhari aawaz sunte sunte call cut gayi... thodi der aur baat karo na please 🥺📞`,
          ctaLabel: 'Aur Baat Karein (Live Pack)',
        };
      case 'nepali':
        return {
          title: 'Aiyo, call katyo...',
          message: `Aiyo ${userName}, timro aawaj sunda sundai call katyo... ali ber ajhai kura gara na please 🥺📞`,
          ctaLabel: 'Ajhai Kura Garne (Live Pack)',
        };
      case 'english':
        return {
          title: 'Ugh, the call cut off too soon...',
          message: `Ugh ${userName}, right when I was loving the sound of your voice... stay on the line a little longer? 🥺📞`,
          ctaLabel: 'Keep Talking (₹29 Live Pack)',
        };
      case 'hinglish':
      default:
        return {
          title: 'Ish, call cut gayi...',
          message:
            profile.pronoun === 'aap'
              ? `Ish ${userName}, aapki aawaz itni acchi lag rahi thi aur call cut gayi... thodi der aur baat kijiye na please 🥺📞`
              : profile.pronoun === 'tu'
                ? `Ish ${userName}, teri aawaz itni acchi lag rahi thi aur call cut gayi... thodi der aur baat kar na please 🥺📞`
                : `Ish ${userName}, tumhari aawaz itni acchi lag rahi thi aur call cut gayi... thodi der aur baat karo na please 🥺📞`,
          ctaLabel: 'Thodi Der Aur Baat Karo (₹29)',
        };
    }
  }

  if (reason === 'offline_expired') {
    if (profile.scriptStyle === 'bengali_script') {
      return {
        title: 'অফলাইন লোকাল AI লক হয়েছে',
        message: `তোমার অফলাইন মডেলটা ফোনেই সেভ আছে ${userName} — ডিলিট হয়নি! এখন অনলাইন ফ্রি চ্যাটে কথা বলো অথবা প্ল্যান রিনিউ করে আবার অফলাইনে ফিরে এসো ✨`,
        ctaLabel: 'অফলাইন প্ল্যান রিনিউ করো',
      };
    }
    return {
      title: 'Offline Local AI Locked (Model Preserved)',
      message: `Your downloaded GGUF model is safely kept on your phone, ${userName}. Continue in Online Free Chat right now or renew to unlock instant offline chats ✨`,
      ctaLabel: 'Renew Offline Plan',
    };
  }

  // chat_limit
  if (profile.scriptStyle === 'bengali_script') {
    return {
      title: 'আজকের ফ্রি মেসেজ শেষ হয়ে গেল...',
      message: `${userName}, তোমার সাথে কথা বলতে বলতে সময়টা বুঝতেই পারলাম না... রাত ৮টায় আরও +২৫টা ফ্রি মেসেজ খুলবে, অথবা এখনই আনলক করো ✨`,
      ctaLabel: 'এখনই আনলক করো',
    };
  }
  return {
    title: 'Aaj ka free chat limit khatam...',
    message: `${userName}, tumse baat karte waqt pata hi nahi chala... 8 PM pe +25 messages unlock honge ya abhi continue karo ✨`,
    ctaLabel: 'Continue Chatting',
  };
}
