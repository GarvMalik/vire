import { z } from 'zod'

export const Track = z.enum(['fi', 'en'])
export type Track = z.infer<typeof Track>

export const Cefr = z.enum(['A1.1', 'A1.2', 'A1.3', 'A2.1', 'A2.2', 'B1.1', 'B1.2', 'B2.1', 'B2.2', 'C1', 'C2'])
export type Cefr = z.infer<typeof Cefr>

/** The six study modes of REQ-006. */
export const Mode = z.enum(['flip', 'typed', 'register', 'listen', 'decide', 'upgrade'])
export type Mode = z.infer<typeof Mode>
/** The modes the study view can show. Cards of other modes would be stored, but no queue or count would include them. */
export const STUDY_MODES: readonly Mode[] = Mode.options

/** `standard` is kirjakieli and `spoken` is puhekieli. They are registers, not right and wrong. */
export const Register = z.enum(['standard', 'spoken'])
export type Register = z.infer<typeof Register>

const line = z.string().trim().min(1).max(600)

export const Example = z.object({
  standard: line,
  spoken: line.nullable(),
  /** The spoken line says it in other words, so it cannot be compared with the standard one word by word. */
  reworded: z.boolean().optional(),
  regional: line.nullable(),
  gloss: line.nullable(),
})
export type Example = z.infer<typeof Example>

/** One line of a conversation. `you` is the learner (REQ-034). */
export const Turn = Example.extend({ who: z.enum(['you', 'they']) })
export type Turn = z.infer<typeof Turn>

/** A file in src/pictures, without `.svg`. */
export const PictureName = z.string().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)

/** `*form*` marks a cited word form in notes, reasons, glosses and the `form` line. It gets the card's `lang`, and italics in running text (DESIGN.md 2.3). */
export function splitForms(text: string): { text: string; form: boolean }[] {
  return text
    .split(/\*([^*\n]+)\*/)
    .map((part, i) => ({ text: part, form: i % 2 === 1 }))
    .filter((part) => part.text !== '')
}

export const RuleNote = z.object({
  text: z.string().trim().min(1).max(900),
  /** `remark`: the lines under a and b comment on them and do not translate them, so they get no quotes. */
  contrast: z.object({ a: line, aGloss: line.nullable(), b: line, bGloss: line.nullable(), remark: z.boolean().optional() }).nullable(),
})
export type RuleNote = z.infer<typeof RuleNote>

/** Everything that may be on screen before the answer. Nothing here may give the answer away. */
export const CardPrompt = z.object({
  lang: Track,
  instruction: line,
  /** The headword or sentence. In a typed card, `___` marks the gap. */
  text: line,
  /** Base form or other cue for a typed card, such as "pöytä". */
  cue: line.nullable(),
  gloss: line.nullable(),
  /** The choices in `listen` and `decide` cards. The right one is the answer's `display`. */
  options: z.array(line).min(2).max(4).optional(),
  /** A conversation: what was said before the turn that is asked for, and nothing if that one opens it. Absent on every other card. */
  turns: z.array(Turn).max(3).optional(),
  /** A picture that is itself the question (REQ-029). `alt` says in English what it shows, and never the Finnish word. */
  picture: z.object({ name: PictureName, alt: line }).optional(),
  /** What is spoken aloud on a `listen` card when it differs from `answer.display`. Never shown before reveal (REQ-006). */
  audio: line.optional(),
})
export type CardPrompt = z.infer<typeof CardPrompt>

export const CardAnswer = z.object({
  lang: Track,
  /** The answer as shown after reveal. */
  display: line,
  /** The register asked for, if it matters. `spoken`: the usual spoken variants of an accepted form are accepted too. */
  register: Register.optional(),
  /** Accepted typed answers. The first is the model answer. */
  accept: z.array(line).max(20),
  /** Real words that are wrong here, each with its reason, which may contain `*form*` marks. These win over the analyser. */
  reject: z.array(z.object({ text: line, reason: line })).max(20),
  /** What the analyser must find for an unlisted form to be accepted (REQ-010). */
  lemma: line.nullable(),
  features: z.record(z.string(), z.string()).nullable(),
  /** Short morphological gloss in mono type, such as "pöytä, adessive, t→d". */
  form: line.nullable(),
  note: RuleNote.nullable(),
  examples: z.array(Example).max(6),
  /** How a conversation goes on after the turn asked for. */
  turns: z.array(Turn).max(3).optional(),
})
export type CardAnswer = z.infer<typeof CardAnswer>
