/**
 * Minimal DOCX text extraction for concept design documents.
 *
 * A .docx is a ZIP archive whose body lives in word/document.xml. Concept
 * designs are usually written in Word, so the studio reads the paragraphs and
 * table cells directly instead of asking the author to convert the file first.
 * Only the body text is needed; styles, comments, headers and images are
 * intentionally ignored.
 */

import zlib from 'node:zlib'

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 65557)
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset
  }
  return -1
}

function readZipEntry(buffer, wanted) {
  const eocd = findEndOfCentralDirectory(buffer)
  if (eocd < 0) throw new Error('Not a ZIP archive; the file is not a valid DOCX.')
  const entryCount = buffer.readUInt16LE(eocd + 10)
  const directoryOffset = buffer.readUInt32LE(eocd + 16)
  let cursor = directoryOffset
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) break
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    if (name === wanted) {
      const localNameLength = buffer.readUInt16LE(localOffset + 26)
      const localExtraLength = buffer.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLength + localExtraLength
      const data = buffer.subarray(start, start + compressedSize)
      return method === 0 ? data : zlib.inflateRawSync(data)
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return null
}

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** Convert WordprocessingML into plain text with paragraph and cell breaks. */
export function wordXmlToText(xml) {
  const withBreaks = String(xml ?? '')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:tr>/g, '\n')
  const text = withBreaks.replace(/<[^>]+>/g, '')
  return decodeEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/**
 * Extract the body text of a DOCX buffer.
 *
 * @param {Buffer|Uint8Array} buffer
 * @returns {string}
 */
export function extractDocxText(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  const xml = readZipEntry(bytes, 'word/document.xml')
  if (!xml) throw new Error('The DOCX has no word/document.xml body.')
  return wordXmlToText(xml.toString('utf8'))
}

/**
 * Decode a plain text buffer.
 *
 * Design documents saved by Chinese Word/Notepad are commonly GBK; a strict
 * UTF-8 decode decides, then GB18030 (a GBK superset) is used as the fallback so
 * Chinese text is not replaced by U+FFFD.
 *
 * @param {Buffer|Uint8Array} buffer
 * @returns {string}
 */
export function decodeText(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes)
    } catch {
      return bytes.toString('latin1')
    }
  }
}
