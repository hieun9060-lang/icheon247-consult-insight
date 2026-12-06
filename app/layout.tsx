import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = { title: '상담 인사이트 · 이천247 (내부용)', robots: { index: false, follow: false } };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ko"><body>{children}</body></html>;
}
