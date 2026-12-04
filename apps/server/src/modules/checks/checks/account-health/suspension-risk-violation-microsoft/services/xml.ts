// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/services/xml.ts
//
// A direct-child reader, for the two response shapes where the shared first-match helpers in
// checks/services/microsoft-ads.ts return the wrong element.
//
// An AssetGroup serialises as BusinessName, CallToAction, Descriptions, EditorialStatus, …, Id, …
// and `Descriptions` holds AssetLink/Asset elements that each carry their own <Id> and
// <EditorialStatus>. `xmlText(block, 'Id')` therefore returns an *asset's* id, and
// `xmlText(block, 'EditorialStatus')` an *asset link's* status. Measured on the five live asset
// groups of account 188281158 on 9 October 2026: four of five ids were wrong, and one asset
// group whose own EditorialStatus is Disapproved read as Active, which would have been a missed
// policy violation. An AdExtensionAssociation has the same shape: its nested <AdExtension>
// carries its own Id and Status.
//
// Wrong ids surface as AssetGroupIdInvalid from GetAssetGroupsEditorialReasons rather than as a
// quietly wrong answer, which is the only reason this was caught.
//
// This stays local to the check: checks/services/microsoft-ads.ts is shared by five other checks
// and its first-match behaviour is correct for their flatter responses.

/** Matches one tag: 1 = "/" when closing, 2 = name without prefix, 4 = "/" when self-closing. */
const TAG = /<(\/?)(?:[\w.-]+:)?([A-Za-z][\w.-]*)((?:\s[^>]*?)?)(\/?)>/g;

const DECODE: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

const decode = (s: string) =>
  s
    .replace(/&(?:amp|lt|gt|quot|apos);/g, (m) => DECODE[m] ?? m)
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCharCode(Number(d)));

/**
 * Inner XML of each element named `name` that is a DIRECT child of `block`, in order.
 * Elements of the same name nested deeper are ignored.
 */
export function directChildren(block: string, name: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let openAt: number | null = null;
  TAG.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG.exec(block)) !== null) {
    const closing = match[1] === '/';
    const tag = match[2]!;
    const selfClosing = match[4] === '/';

    if (!closing && selfClosing) {
      // A self-closing direct child has no content; `<x i:nil="true"/>` reads as absent.
      continue;
    }
    if (!closing) {
      if (depth === 0 && tag === name) openAt = match.index + match[0].length;
      depth += 1;
      continue;
    }
    depth -= 1;
    if (depth === 0 && tag === name && openAt !== null) {
      out.push(block.slice(openAt, match.index));
      openAt = null;
    }
  }
  return out;
}

/** Decoded, trimmed text of the first direct child named `name`; null when absent or empty. */
export function directText(block: string, name: string): string | null {
  const [first] = directChildren(block, name);
  if (first === undefined) return null;
  const text = decode(first).trim();
  return text === '' ? null : text;
}

/** Digits-only direct child, for ids. Null when absent or not a plain number. */
export function directId(block: string, name: string): string | null {
  const text = directText(block, name);
  return text !== null && /^\d+$/.test(text) ? text : null;
}
