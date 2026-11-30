import React from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** ป้าย new ข้างชื่อ (`newBadge.ts` · เข้ามาใน 24 ชม.) — ประกอบจาก Badge ของ shadcn */
const NewBadge: React.FC<{ className?: string }> = ({ className }) => (
  <Badge className={cn('ml-1.5 rounded-full px-1.5 py-0 align-middle text-xs font-medium', className)} data-testid="new-badge">
    new
  </Badge>
);

export default NewBadge;
