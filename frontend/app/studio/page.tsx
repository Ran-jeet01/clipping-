import type { Metadata } from 'next';
import Dashboard from '@/components/Dashboard';

export const metadata: Metadata = {
  title: 'Clips Studio — AutoClip AI',
  description: 'Transform long-form YouTube videos into high-retention 9:16 vertical shorts.',
};

export default function StudioPage() {
  return <Dashboard initialTab="studio" />;
}

