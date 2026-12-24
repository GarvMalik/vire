// Enforces the ban list in DESIGN.md section 9 on src/. Deterministic: text, class and AST scans, no judgement.
//   node scripts/audit-ui.mjs [folder]
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import ts from 'typescript'

/** Exceptions, each with a reason: { rule, file, text, reason }. Starts empty on purpose. */
const ALLOW = []

const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe|black|white'
// A class may carry variants (hover:, md:) and a leading or trailing "!".
const cls = (body) => new RegExp(`^(?:[^\\s:]+:)*!?-?(?:${body})!?$`)
const CLASS_RULES = [
  ['S01', cls('bg-gradient-.*|bg-linear.*|bg-radial.*|bg-conic.*|from-.+|via-.+|to-(?!b$).+|shadow-(?!layer$|none$).+\\/\\d+|(?:inset-)?(?:shadow|ring|drop-shadow)-(?:fjord|pine|ochre|terracotta|slate-en).*'), 'gradient or glow'],
  ['S02', cls('backdrop-.*'), 'backdrop effect'],
  ['S06', cls('(?:inset-|drop-)?shadow(?:-(?!layer$|none$).+)?'), 'shadow other than shadow-layer'],
  ['S07', cls('transition-all|animate-(?!none$).+|ease-in'), 'banned motion'],
  ['S09', cls('uppercase|bg-clip-text'), 'all caps or clipped text'],
  ['S13', cls(`(?:bg|text|border|border-[xytrblse]|ring|outline|fill|stroke|decoration|accent|caret|divide|placeholder|from|via|to|shadow)-(?:${PALETTE})(?:-\\d{2,3})?(?:\\/\\d+)?`), 'default Tailwind colour'],
  ['S13', /^(?:[^\s:]+:)*!?-?[a-z][a-z-]*-(?:\[[^\]]+\]|\([^)]+\))(?:\/\S+)?!?$/, 'arbitrary value'],
  ['S14', cls('(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|min-h|max-w|max-h|inset|inset-x|inset-y|top|right|bottom|left|translate-x|translate-y)-\\d+\\.(?:25|5|75)'), 'fractional spacing half-step'],
]
const FONTS = /\b(?:Inter|Roboto|Arial|Open Sans|Montserrat|Space Grotesk|Helvetica(?: Neue)?|Poppins|Lato)\b/
const COLOUR = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lch|lab)\(/i
const EMOJI = /\p{Extended_Pictographic}/u

function auditCss(source, file) {
  const out = []
  const add = (rule, node, message) => out.push({ rule, file, line: node.source?.start?.line ?? 1, message })
  const tokens = file.endsWith('tokens.css')
  const root = postcss.parse(source, { from: file })
  root.walkDecls((d) => {
    const v = d.value
    if (/gradient\(/.test(v)) add('S01', d, 'gradient')
    if (/^(?:-webkit-)?backdrop-filter$/.test(d.prop)) add('S02', d, 'backdrop effect')
    if (FONTS.test(v) && /font/.test(d.prop)) add('S03', d, `font ${FONTS.exec(v)[0]}`)
    if (!tokens && (COLOUR.test(v) || (/colou?r|background|border|outline|fill|stroke|shadow/.test(d.prop) && /\b(?:black|white)\b/.test(v)))) add('S04', d, `raw colour ${v}`)
    if (tokens && /#(?:000|fff)(?:000|fff)?\b|\b(?:black|white)\b/i.test(v)) add('S04', d, 'pure black or white')
    if (/box-shadow/.test(d.prop) && !/^(?:none|var\(--shadow-layer\))$/.test(v)) add('S06', d, 'shadow other than shadow-layer')
    if (/^transition(?:-property)?$/.test(d.prop) && /\ball\b/.test(v)) add('S07', d, 'transition: all')
    if (/^(?:transition|animation)/.test(d.prop) && /\bease-in(?!-)/.test(v)) add('S07', d, 'ease-in')
    if (/^animation/.test(d.prop) && /\binfinite\b/.test(v)) add('S07', d, 'endless animation')
    if (d.prop === 'text-transform' && v === 'uppercase') add('S09', d, 'all caps')
    if (/^outline(?:-style|-width)?$/.test(d.prop) && /^(?:none|0(?:px)?)$/.test(v) && !/:focus:not\(:focus-visible\)/.test(d.parent.selector ?? '')) {
      const base = (d.parent.selector ?? '').replace(/:focus(?!-)/g, '')
      let replaced = false
      root.walkRules((r) => {
        if (r !== d.parent && r.selector.includes(':focus-visible') && r.selector.replace(/:focus-visible/g, '').trim() === base.trim()) {
          r.walkDecls(/^(?:outline|box-shadow)/, (x) => { if (!/^(?:none|0)$/.test(x.value)) replaced = true })
        }
      })
      if (!replaced) add('S08', d, 'outline removed without a :focus-visible replacement')
    }
  })
  root.walkAtRules('apply', (r) => {
    for (const c of r.params.split(/\s+/)) for (const [rule, re, message] of CLASS_RULES) if (re.test(c)) add(rule, r, `${message}: ${c}`)
  })
  return out
}

function auditCode(source, file) {
  const out = []
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const add = (rule, node, message) => out.push({ rule, file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, message })
  const inSpec = (n) => ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent) || ts.isLiteralTypeNode(n.parent)
  const tagOf = (el) => (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText(sf)
  const attrs = (el) => (ts.isJsxElement(el) ? el.openingElement : el).attributes.properties

  // Fields are labelled by aria-label(ledby), by a surrounding label, or by a label with the same id.
  const htmlFor = new Set()
  const collect = (n) => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'htmlFor' && n.initializer) htmlFor.add(n.initializer.getText(sf))
    ts.forEachChild(n, collect)
  }
  collect(sf)

  const checkString = (node, value) => {
    if (inSpec(node)) return
    if (EMOJI.test(value)) add('S05', node, 'emoji')
    if (FONTS.test(value) && /font/i.test(node.parent.getText(sf).slice(0, 60))) add('S03', node, 'font')
    if (COLOUR.test(value) && !/^#[\w-]*[g-z_-]/i.test(value)) add('S04', node, `raw colour ${value.slice(0, 40)}`)
    if (value.includes('\u2014')) add('S12', node, 'em dash in an interface string')
    const words = value.split(/\s+/).filter(Boolean)
    for (const w of words) for (const [rule, re, message] of CLASS_RULES) if (re.test(w) && (w.includes('-') || w.includes(':') || isClassContext(node))) add(rule, node, `${message}: ${w}`)
    if (words.some((w) => /^(?:[^\s:]+:)*outline-(?:none|hidden)$/.test(w)) && !words.some((w) => /focus-visible:(?:outline|ring)-(?!none|hidden)/.test(w))) add('S08', node, 'outline removed without a focus-visible replacement')
  }
  const isClassContext = (node) => {
    for (let n = node.parent; n; n = n.parent) {
      if (ts.isJsxAttribute(n)) return /class/i.test(n.name.getText(sf))
      if (ts.isJsxElement(n) || ts.isBlock(n)) return false
    }
    return false
  }

  const visit = (n) => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) checkString(n, n.text)
    if (ts.isJsxText(n)) {
      if (EMOJI.test(n.text)) add('S05', n, 'emoji')
      if (n.text.includes('\u2014')) add('S12', n, 'em dash in interface text')
    }
    if (ts.isJsxElement(n)) {
      const text = n.children.filter((c) => !ts.isJsxText(c) || c.text.trim()).map((c) => (ts.isJsxText(c) ? c.text.trim() : ts.isJsxExpression(c) && c.expression && ts.isStringLiteralLike(c.expression) ? c.expression.text.trim() : '\0'))
      if (text.length === 1 && /^loading(?:…|\.{3})?$/i.test(text[0])) add('S10', n, 'bare "Loading"')
    }
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /spinner/i.test(tagOf(n))) add('S10', n, 'spinner')
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const map = new Map(attrs(n).filter(ts.isJsxAttribute).map((a) => [a.name.getText(sf), a.initializer]))
      if (map.has('placeholder') && /^(?:input|textarea|select)$/.test(tagOf(n))) {
        let wrapped = false
        for (let p = n.parent; p; p = p.parent) if (ts.isJsxElement(p) && tagOf(p) === 'label') wrapped = true
        const id = map.get('id')?.getText(sf)
        if (!wrapped && !map.has('aria-label') && !map.has('aria-labelledby') && !(id && htmlFor.has(id))) add('S11', n, 'placeholder without a label')
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

export function audit(source, file) {
  return (file.endsWith('.css') ? auditCss(source, file) : auditCode(source, file)).filter(
    (f) => !ALLOW.some((a) => a.rule === f.rule && file.endsWith(a.file) && f.message.includes(a.text)),
  )
}

/** Course content is language to be studied, and routeTree is generated. */
const SKIP = /^src\/(?:content|db|lib\/shared\/fixtures)\/|routeTree\.gen\.ts$/

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] ?? 'src'
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.(?:css|tsx?)$/.test(f.name))
    .map((f) => relative('.', join(f.parentPath, f.name)))
    .filter((f) => !SKIP.test(f))
  const found = files.flatMap((f) => audit(readFileSync(f, 'utf8'), f))
  for (const f of found) console.error(`${f.file}:${f.line}  ${f.rule}  ${f.message}`)
  console.log(`${files.length} files, ${found.length} findings`)
  process.exit(found.length ? 1 : 0)
}
