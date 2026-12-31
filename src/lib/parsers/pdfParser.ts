export interface PdfPageText {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  pages: PdfPageText[];
  isScannedOrNoText: boolean;
  warnings: string[];
  errorMessage?: string;
}

// Polyfill Promise.try for Node/browser environments where pdfjs-dist v5 expects ES2025 Promise.try
const promiseCtor = Promise as unknown as {
  try?: <T>(fn: (...args: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) => Promise<T>;
};
if (typeof promiseCtor.try !== 'function') {
  promiseCtor.try = function <T>(
    fn: (...args: unknown[]) => T | PromiseLike<T>,
    ...args: unknown[]
  ): Promise<T> {
    return new Promise<T>((resolve) => resolve(fn(...args)));
  };
}
