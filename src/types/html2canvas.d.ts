interface Html2CanvasOptions {
  backgroundColor?: string | null;
  scale?: number;
  useCORS?: boolean;
  logging?: boolean;
  scrollX?: number;
  scrollY?: number;
  width?: number;
  height?: number;
  windowWidth?: number;
  windowHeight?: number;
  onclone?: (clonedDoc: Document) => void;
}

declare global {
  interface Window {
    html2canvas?: (element: HTMLElement, options?: Html2CanvasOptions) => Promise<HTMLCanvasElement>;
  }
}

export {};
