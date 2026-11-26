import type { Metadata } from 'next';
import Dashboard from '@/components/Dashboard';

export const metadata: Metadata = {
  title: 'Social Publishing Hub — AutoClip AI',
  description: 'Schedule and automatically publish your shorts to YouTube, Instagram, and TikTok.',
};

export default function SocialPage() {
  return <Dashboard initialTab="social" />;
}

