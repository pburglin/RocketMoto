import type { ReactNode } from 'react';

export interface FAQTopic {
  id: string;
  title: string;
  items: {
    id: string;
    question: string;
    answer: ReactNode;
    image?: string;
  }[];
}
