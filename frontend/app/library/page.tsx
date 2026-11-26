import type { Metadata } from 'next';
import Dashboard from '@/components/Dashboard';

export const metadata: Metadata = {
  title: 'Video Library — AutoClip AI',
  description: 'Browse, preview, and download your library of AI-generated vertical video clips.',
};

export default function LibraryPage() {
  return <Dashboard initialTab="library" />;
}

