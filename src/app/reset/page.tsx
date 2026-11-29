'use client';

import React, { Suspense } from 'react';
import ResetReviewWorkspace from '@/components/reset-review/ResetReviewWorkspace';
import PageSkeleton from '@/components/ui/PageSkeleton';

export default function ResetPage() {
  return (
    <Suspense
      fallback={<PageSkeleton variant="default" cardsCount={2} showMetrics={false} showControls={true} />}
    >
      <ResetReviewWorkspace initialMode="reset" />
    </Suspense>
  );
}
