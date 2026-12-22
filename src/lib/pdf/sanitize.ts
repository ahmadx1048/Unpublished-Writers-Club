import "server-only";
import { createHash } from "node:crypto";
import { PDFDocument, PDFName } from "pdf-lib";

const PDF_MAGIC = Buffer.from("%PDF-");

export interface SanitizedPdf {
  bytes: Uint8Array;
  sha256: string;
  sizeBytes: number;
}

/**
 * Validates that raw bytes are a non-empty, unencrypted PDF within maxBytes,
 * strips standard Info dictionary fields and XMP Metadata streams, and returns
 * re-serialized bytes + SHA-256 digest.
 *
 * NOTE: Metadata stripping reduces accidental leaks; it cannot guarantee anonymity
 * if identifying text or watermarks appear inside the document body.
 */
export async function sanitizePdf(
  input: Uint8Array,
  maxBytes = 10 * 1024 * 1024,
): Promise<SanitizedPdf> {
  if (input.byteLength === 0 || input.byteLength > maxBytes) {
    throw new Error("INVALID_PDF_SIZE");
  }

  const header = Buffer.from(input.subarray(0, PDF_MAGIC.length));
  if (!header.equals(PDF_MAGIC)) {
    throw new Error("INVALID_PDF_MAGIC");
  }

  const pdfDoc = await PDFDocument.load(input, {
    ignoreEncryption: false,
    updateMetadata: false,
  });

  pdfDoc.setTitle("");
  pdfDoc.setAuthor("");
  pdfDoc.setSubject("");
  pdfDoc.setKeywords([]);
  pdfDoc.setProducer("");
  pdfDoc.setCreator("");

  // Remove XMP Metadata stream from PDF catalog if present.
  pdfDoc.catalog.delete(PDFName.of("Metadata"));

  const sanitized = await pdfDoc.save({ useObjectStreams: true });
  if (sanitized.byteLength === 0 || sanitized.byteLength > maxBytes) {
    throw new Error("INVALID_PDF_SIZE");
  }

  const sha256 = createHash("sha256").update(sanitized).digest("hex");
  return {
    bytes: sanitized,
    sha256,
    sizeBytes: sanitized.byteLength,
  };
}
