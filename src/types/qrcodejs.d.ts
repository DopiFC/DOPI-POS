export interface QRCodeConstructorOptions {
  text: string;
  width?: number;
  height?: number;
  colorDark?: string;
  colorLight?: string;
  correctLevel?: number;
}

export interface QRCodeInstance {
  clear(): void;
  makeCode(text: string): void;
}

export interface QRCodeStatic {
  new (element: HTMLElement | string, option: string | QRCodeConstructorOptions): QRCodeInstance;
  CorrectLevel: {
    L: number;
    M: number;
    Q: number;
    H: number;
  };
}

declare global {
  interface Window {
    QRCode?: QRCodeStatic;
  }
}

export {};
