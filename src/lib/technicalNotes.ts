export const MAX_TECHNICAL_SECTION_NOTES = 12;
export const TECHNICAL_LABEL_MAX_LENGTH = 100;
export const TECHNICAL_MILEPOST_MAX_LENGTH = 40;
export const TECHNICAL_DESCRIPTION_MAX_LENGTH = 400;

export interface TechnicalSectionNoteInput {
  label?: unknown;
  milepost?: unknown;
  description?: unknown;
}

export interface TechnicalNotesProvenance {
  sources?: readonly string[] | null;
  technicalSections?: ReadonlyArray<TechnicalSectionNoteInput | null | undefined> | null;
  technicalSourceUrl?: string | null;
}

export function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeTechDisplayText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  // Keep technical text valid XML even when pasted notes contain controls.
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/gu, ' ')
    .replace(/(?:[a-z][a-z0-9+.-]*:)?\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .replace(/[\ud800-\udbff]$/, '')
    .trim();
}

export function getTechnicalDescriptionLimit(sourceHost: string | null): number {
  // Reserve room for the whole hostname so a clipped domain cannot misidentify a source.
  return sourceHost
    ? Math.min(TECHNICAL_DESCRIPTION_MAX_LENGTH, 436 - sourceHost.length)
    : TECHNICAL_DESCRIPTION_MAX_LENGTH;
}

export function extractListedTechSourceHostname(provenance?: TechnicalNotesProvenance | null): string | null {
  if (!provenance) return null;
  const techUrl = sanitizeHttpsUrl(provenance.technicalSourceUrl);
  if (!techUrl || !Array.isArray(provenance.sources)) return null;
  try {
    const parsed = new URL(techUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
      return null;
    }
    const isListed = provenance.sources.some((entry) => {
      const candidate = sanitizeHttpsUrl(entry);
      if (!candidate) return false;
      const candidateParsed = new URL(candidate);
      return !candidateParsed.username && !candidateParsed.password && candidate === techUrl;
    });
    if (!isListed) return null;
    return parsed.hostname.length <= 253 ? parsed.hostname : null;
  } catch {
    return null;
  }
}

/**
 * Formats public technical section warnings for GPX metadata `<desc>`.
 * Includes only label, milepost, description, and credential-free listed HTTPS
 * source hostname. Skips empty labels, deduplicates entries, and caps at 12.
 */
export function formatTechnicalSectionsForGpx(provenance?: TechnicalNotesProvenance | null): string {
  const sections = provenance?.technicalSections;
  if (!Array.isArray(sections) || sections.length === 0) return '';
  const sourceHost = extractListedTechSourceHostname(provenance);
  // GPX can retain complete catalog text beyond the offline card limits.
  const seen = new Set<string>();
  const entries: string[] = [];

  for (const section of sections) {
    if (entries.length >= MAX_TECHNICAL_SECTION_NOTES) break;
    if (!section || typeof section !== 'object') continue;
    const label = sanitizeTechDisplayText(section.label, 120);
    if (!label) continue;
    const milepost = sanitizeTechDisplayText(section.milepost, 60);
    const description = sanitizeTechDisplayText(section.description, 500);
    const entry = [
      label,
      milepost ? `Milepost: ${milepost}` : '',
      description,
    ]
      .filter(Boolean)
      .join(' · ');
    const dedupKey = entry.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    entries.push(entry);
  }

  if (entries.length === 0) return '';
  const prefix = entries.length === 1 ? 'Technical section:' : 'Technical sections:';
  const body = entries.join(' | ');
  return sourceHost ? `${prefix} ${body} · Source: ${sourceHost}` : `${prefix} ${body}`;
}
