/**
 * Video Lesson Block Generator, Parser & Deduplicator for Life OS
 * Universal multi-platform video lesson support (YouTube, TikTok, Instagram, X, Facebook, Telegram, Direct MP4, etc.)
 * Supports HTML data-attribute format and markdown syntax:
 * :::video-lesson{id="..." url="..." title="..." start="..." platform="..."}:::
 * Guarantees exactly ONE video block per video ID without duplicate iframes.
 */

import { parseUniversalVideoUrl, extractYouTubeVideoDetails } from './universalVideo';
import type { VideoLessonItem } from '@/types';
export type { VideoLessonItem };

export interface VideoLessonData {
  videoId: string;
  url: string;
  title: string;
  startTime: number;
  platform?: string;
}

export interface VideoBlockRenderOptions extends VideoLessonData {
  isEditMode?: boolean;
  isFocusSpace?: boolean;
}

/**
 * Checks whether a document represents a Video Lesson
 */
export function isDocVideoLesson(doc: {
  docType?: string;
  tags?: string[];
  content?: string;
  title?: string;
  videoLessons?: unknown[];
} | null | undefined): boolean {
  if (!doc) return false;
  if (doc.docType === 'video-lesson') return true;
  if (Array.isArray(doc.videoLessons) && doc.videoLessons.length > 0) return true;
  if (Array.isArray(doc.tags) && doc.tags.some((t) => {
    const lower = (t || '').toLowerCase();
    return lower === 'video-lesson' || lower === 'video' || lower === 'video lesson';
  })) {
    return true;
  }
  // Never reclassify an explicit written book/document as a video lesson just because its text contains a video URL
  if (doc.docType === 'document') return false;
  const content = doc.content || '';
  if (/data-video-lesson=["']true["']|class=["'][^"']*\bvideo-lesson-block\b|:::video-lesson\{|youtube-nocookie\.com\/embed\/|youtube\.com\/embed\/|youtu\.be\/|youtube\.com\/watch|tiktok\.com|instagram\.com\/reel/i.test(content)) {
    return true;
  }
  return false;
}

/**
 * Strips clipboard HTML fragment markers (e.g. Windows/Chromium <!--StartFragment--> / <!--EndFragment-->)
 * and recovers any book HTML previously trapped inside unclosed comments when `-->` was turned into `- &rarr;`.
 */
export function stripAndRecoverHtmlComments(input: string): string {
  if (!input || typeof input !== 'string') return '';
  let out = input;

  // 1. Recover content trapped inside corrupted StartFragment / EndFragment comments
  if (/<!--\s*(?:StartFragment|EndFragment)/i.test(out)) {
    out = out
      .replace(/<!--\s*StartFragment(?:(?:\s*-+\s*(?:&rarr;|→)\s*)+|-->)/gi, '')
      .replace(/<!--\s*EndFragment(?:(?:\s*-+\s*(?:&rarr;|→)\s*)+(?:-->)?|-->)/gi, '')
      .replace(/(?:\s*-+\s*(?:&rarr;|→)\s*)+-->\s*$/g, '');
  }

  // 2. Recover any generic HTML comment whose closing `-->` was corrupted into `- &rarr;` before HTML tags
  if (/<!--[^<>]*?-\s*(?:&rarr;|→)/.test(out)) {
    out = out
      .replace(/<!--[^<>]*?(?:-\s*(?:&rarr;|→)\s*)+/g, '')
      .replace(/(?:\s*-+\s*(?:&rarr;|→)\s*)*-->\s*$/g, '');
  }

  // 3. Strip standard closed HTML comments (<!--StartFragment-->, <!--EndFragment-->, Office comments)
  out = out.replace(/<!--[\s\S]*?-->/g, '');

  return out;
}

/**
 * Checks whether a document represents a written book, guide, or reading document.
 * Documents with video embeds are STILL books if they contain study notes, book tags, or reading progress!
 */
export function isDocBookOrDocument(doc: {
  docType?: string;
  tags?: string[];
  content?: string;
  title?: string;
  category?: string;
  readProgress?: number;
  totalPages?: number;
} | null | undefined): boolean {
  if (!doc) return false;
  // If explicitly tagged or marked as a book, reading material, or imported doc, always true
  if (Array.isArray(doc.tags) && doc.tags.some((t) => {
    const lower = (t || '').toLowerCase();
    return lower === 'book' || lower === 'reading' || lower === 'pdf' || lower === 'imported' || lower === 'notes' || lower === 'guide' || lower === 'manual';
  })) {
    return true;
  }
  // If user has reading progress or pages tracked, it is a book
  if ((doc.readProgress !== undefined && doc.readProgress > 0) || doc.totalPages) {
    return true;
  }
  // Standard document type
  if (!doc.docType || doc.docType === 'document') {
    return true;
  }
  // Even if docType === 'video-lesson', if it has written notes, it is also a study book
  const content = doc.content || '';
  if (content.length > 250) {
    return true;
  }
  return false;
}

/**
 * Extracts all video lessons / parts from a document.
 * Returns existing doc.videoLessons if present, or extracts all video blocks
 * from markdown/HTML content, with fallback to primary video.
 */
export function extractAllVideoLessons(
  content: string,
  existingVideoLessons?: VideoLessonItem[],
  fallbackTitle?: string
): VideoLessonItem[] {
  if (Array.isArray(existingVideoLessons) && existingVideoLessons.length > 0) {
    return existingVideoLessons.map((item, idx) => ({
      ...item,
      id: item.id || `video-${idx}`,
      title: item.title || `Lesson ${idx + 1}`,
    }));
  }

  const lessons: VideoLessonItem[] = [];
  const seen = new Set<string>();

  // 1. Markdown custom syntax: :::video-lesson{...}:::
  const mdMatches = Array.from((content || '').matchAll(/:::video-lesson\{([^}]+)\}:::/g));
  for (const match of mdMatches) {
    const attrs = match[1];
    const idMatch = attrs.match(/id="([^"]+)"/);
    const urlMatch = attrs.match(/url="([^"]+)"/);
    const titleMatch = attrs.match(/title="([^"]+)"/);
    const startMatch = attrs.match(/start="([^"]+)"/);
    const platformMatch = attrs.match(/platform="([^"]+)"/);

    let rawId = idMatch ? idMatch[1] : '';
    let rawUrl = urlMatch ? urlMatch[1] : (rawId && !rawId.startsWith('custom-') ? `https://www.youtube.com/watch?v=${rawId}` : '');
    let platform = platformMatch ? platformMatch[1] : undefined;

    const yt = extractYouTubeVideoDetails(rawUrl) || extractYouTubeVideoDetails(rawId);
    if (yt) {
      rawId = yt.videoId;
      platform = 'youtube';
      if (!rawUrl || rawUrl.includes('custom-')) rawUrl = `https://www.youtube.com/watch?v=${yt.videoId}`;
    }

    const key = rawId || rawUrl;
    if (key && !seen.has(key)) {
      seen.add(key);
      lessons.push({
        id: `vid-${lessons.length}`,
        videoId: rawId,
        url: rawUrl,
        title: titleMatch ? titleMatch[1] : (lessons.length === 0 ? (fallbackTitle || 'Lesson 1') : `Lesson ${lessons.length + 1}`),
        startTime: startMatch ? parseInt(startMatch[1], 10) : (yt?.startTime || 0),
        platform,
      });
    }
  }

  // 2. HTML block matches: class="video-lesson-block" or data-video-lesson="true"
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined' && content) {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(content, 'text/html');
      const blocks = Array.from(doc.querySelectorAll<HTMLElement>('.video-lesson-block, [data-video-lesson="true"]'));
      for (const block of blocks) {
        let videoId = block.getAttribute('data-video-id') || '';
        let url = block.getAttribute('data-url') || '';
        const title = block.getAttribute('data-title') || '';
        const startTime = parseInt(block.getAttribute('data-start') || '0', 10);
        let platform = block.getAttribute('data-platform') || undefined;

        if (!url) {
          const a = block.querySelector<HTMLAnchorElement>('a[href]');
          if (a?.href) url = a.href;
        }

        const yt = extractYouTubeVideoDetails(url) || extractYouTubeVideoDetails(videoId);
        if (yt) {
          videoId = yt.videoId;
          platform = 'youtube';
          if (!url || url.includes('custom-')) url = `https://www.youtube.com/watch?v=${yt.videoId}`;
        }

        const key = videoId || url;
        if (key && !seen.has(key)) {
          seen.add(key);
          lessons.push({
            id: `vid-${lessons.length}`,
            videoId,
            url,
            title: title || (lessons.length === 0 ? (fallbackTitle || 'Lesson 1') : `Lesson ${lessons.length + 1}`),
            startTime,
            platform,
          });
        }
      }
    } catch {
      // non-fatal
    }
  }

  // 3. Fallback to single primary video if nothing found yet
  if (lessons.length === 0) {
    const single = extractVideoLessonData(content);
    if (single && (single.videoId || single.url)) {
      lessons.push({
        id: 'vid-0',
        videoId: single.videoId,
        url: single.url,
        title: single.title || fallbackTitle || 'Lesson 1',
        startTime: single.startTime || 0,
        platform: single.platform,
      });
    }
  }

  return lessons;
}

/**
 * Extracts primary video lesson data from content string
 */
export function extractVideoLessonData(content: string): VideoLessonData | null {
  if (!content) return null;

  // 1. Markdown syntax: :::video-lesson{...}:::
  const mdMatch = content.match(/:::video-lesson\{([^}]+)\}:::/);
  if (mdMatch) {
    const idMatch = mdMatch[1].match(/id="([^"]+)"/);
    const urlMatch = mdMatch[1].match(/url="([^"]+)"/);
    const titleMatch = mdMatch[1].match(/title="([^"]+)"/);
    const startMatch = mdMatch[1].match(/start="([^"]+)"/);
    const platformMatch = mdMatch[1].match(/platform="([^"]+)"/);

    let rawId = idMatch ? idMatch[1] : '';
    let rawUrl = urlMatch ? urlMatch[1] : (rawId && !rawId.startsWith('custom-') ? `https://www.youtube.com/watch?v=${rawId}` : '');
    let platform = platformMatch ? platformMatch[1] : undefined;

    const yt = extractYouTubeVideoDetails(rawUrl) || extractYouTubeVideoDetails(rawId);
    if (yt) {
      rawId = yt.videoId;
      platform = 'youtube';
      if (!rawUrl || rawUrl.includes('custom-')) {
        rawUrl = `https://www.youtube.com/watch?v=${yt.videoId}`;
      }
    }

    if (rawId) {
      return {
        videoId: rawId,
        url: rawUrl,
        title: titleMatch ? titleMatch[1] : 'Video Lesson',
        startTime: startMatch ? parseInt(startMatch[1], 10) : (yt?.startTime || 0),
        platform,
      };
    }
  }

  // 2. HTML block data attributes
  const idMatch = content.match(/data-video-id=["']([^"']+)["']/i);
  if (idMatch && idMatch[1]) {
    const urlMatch = content.match(/data-url=["']([^"']+)["']/i);
    const titleMatch = content.match(/data-title=["']([^"']+)["']/i);
    const startMatch = content.match(/data-start=["']([^"']+)["']/i);
    const platformMatch = content.match(/data-platform=["']([^"']+)["']/i);

    let rawId = idMatch[1];
    let rawUrl = urlMatch ? urlMatch[1] : (rawId && !rawId.startsWith('custom-') ? `https://www.youtube.com/watch?v=${rawId}` : '');
    let platform = platformMatch ? platformMatch[1] : undefined;

    const yt = extractYouTubeVideoDetails(rawUrl) || extractYouTubeVideoDetails(rawId);
    if (yt) {
      rawId = yt.videoId;
      platform = 'youtube';
      if (!rawUrl || rawUrl.includes('custom-')) {
        rawUrl = `https://www.youtube.com/watch?v=${yt.videoId}`;
      }
    }

    return {
      videoId: rawId,
      url: rawUrl,
      title: titleMatch ? titleMatch[1] : 'Video Lesson',
      startTime: startMatch ? parseInt(startMatch[1], 10) : (yt?.startTime || 0),
      platform,
    };
  }

  // 3. YouTube or other iframe embed
  const iframeMatch = content.match(/src=["']([^"']+)["']/i);
  if (iframeMatch && iframeMatch[1]) {
    const src = iframeMatch[1];
    const ytMatch = src.match(/(?:youtube-nocookie|youtube)\.com\/embed\/([a-zA-Z0-9_-]{11})(?:\?([^"']*))?/i);
    if (ytMatch) {
      const videoId = ytMatch[1];
      const params = new URLSearchParams(ytMatch[2] || '');
      const startTime = parseInt(params.get('start') || '0', 10);
      return {
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: 'Video Lesson',
        startTime,
        platform: 'youtube',
      };
    }
  }

  // 4. Standalone YouTube URL in content
  const ytFallbackMatch = content.match(/https?:\/\/(?:www\.)?(?:youtube\.com\/[^\s"'>]+|youtu\.be\/[a-zA-Z0-9_-]+)/i);
  if (ytFallbackMatch) {
    const yt = extractYouTubeVideoDetails(ytFallbackMatch[0]);
    if (yt) {
      return {
        videoId: yt.videoId,
        url: ytFallbackMatch[0],
        title: 'Video Lesson',
        startTime: yt.startTime,
        platform: 'youtube',
      };
    }
  }

  return null;
}

/**
 * Extracts practice and study notes from a video lesson content string
 * by removing the video lesson embed block or markdown tag.
 */
export function extractVideoLessonNotes(content: string): string {
  if (!content) return '';

  let notes = content
    // Remove markdown custom block: :::video-lesson{...}:::
    .replace(/:::video-lesson\{[^}]*\}:::/gi, '')
    // Remove HTML video lesson block
    .replace(/<div[^>]*class=["'][^"']*\bvideo-lesson-block\b[^"']*["'][^>]*>[\s\S]*?<\/div>\s*<\/div>/gi, '')
    .replace(/<div[^>]*data-video-lesson=["']true["'][^>]*>[\s\S]*?<\/div>\s*<\/div>/gi, '')
    // Remove standalone iframes and frame wraps
    .replace(/<div[^>]*class=["'][^"']*\bvideo-lesson-frame-wrap\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<iframe[^>]*src=["'][^"']*(?:youtube-nocookie|youtube|tiktok|instagram|twitter|facebook|vimeo)[^"']*["'][^>]*><\/iframe>/gi, '')
    .replace(/<video[^>]*src=["'][^"']*["'][^>]*><\/video>/gi, '')
    // Clean up stray timestamp chips or stuck badges
    .replace(/<button[^>]*class=["'][^"']*video-timestamp-chip[^"']*["'][^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<span[^>]*class=["'][^"']*video-timestamp-chip[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, '')
    .trim();

  if (!notes) {
    notes = '### Practice & Study Notes\n- Key chords, tabs, and study insights...';
  }

  return notes;
}

/**
 * Generates semantic, robust HTML for a Universal Video Lesson card.
 * Embedded players play directly inline inside the document.
 */
export function generateVideoBlockHtml(options: VideoBlockRenderOptions): string {
  const { videoId: rawVideoId, url: rawUrl, title, startTime: rawStartTime = 0, isEditMode = false, isFocusSpace = false } = options;
  const safeTitle = (title || 'Video Lesson').replace(/"/g, '&quot;');

  // Robust YouTube URL and ID detection
  const ytDetails = extractYouTubeVideoDetails(rawUrl) || extractYouTubeVideoDetails(rawVideoId);
  const isYouTube = Boolean(
    ytDetails ||
    options.platform === 'youtube' ||
    (rawUrl && (rawUrl.includes('youtu.be') || rawUrl.includes('youtube.com') || rawUrl.includes('youtube-nocookie.com'))) ||
    (rawVideoId && /^[a-zA-Z0-9_-]{11}$/.test(rawVideoId))
  );

  let platform = options.platform || 'youtube';
  let platformName = 'Video';
  let videoId = rawVideoId || '';
  let startTime = rawStartTime || 0;
  let isVertical = false;
  let innerMediaHtml = '';
  let safeUrl = (rawUrl || '').replace(/"/g, '&quot;');

  if (isYouTube) {
    const effectiveId =
      ytDetails?.videoId ||
      (rawVideoId && /^[a-zA-Z0-9_-]{11}$/.test(rawVideoId)
        ? rawVideoId
        : rawUrl?.match(/(?:v=|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/)?.[1] || '');
    const effectiveStart =
      ytDetails && ytDetails.startTime > 0
        ? ytDetails.startTime
        : rawStartTime ?? 0;
    const isShorts = ytDetails?.isShorts || Boolean(rawUrl?.includes('/shorts/'));

    platform = 'youtube';
    platformName = isShorts ? 'YouTube Shorts' : 'YouTube';
    videoId = effectiveId || rawVideoId || '';
    startTime = effectiveStart;
    isVertical = isShorts;

    if (!safeUrl || safeUrl.includes('custom-')) {
      safeUrl = isShorts
        ? `https://www.youtube.com/shorts/${videoId}`
        : `https://www.youtube.com/watch?v=${videoId}${startTime > 0 ? `&t=${startTime}s` : ''}`;
    }

    const ytEmbedUrl = `https://www.youtube.com/embed/${videoId}?rel=0${startTime > 0 ? `&start=${startTime}` : ''}`;
    innerMediaHtml = `<iframe src="${ytEmbedUrl}" title="${safeTitle}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
  } else {
    // Universal parsing for other platforms (Vimeo, TikTok, Instagram, Direct MP4, etc.)
    const parsed = parseUniversalVideoUrl(rawUrl || rawVideoId);
    platform = parsed ? parsed.platform : (options.platform || 'custom');
    platformName = parsed ? parsed.platformName : 'Video';
    isVertical = parsed ? parsed.aspectRatio === '9/16' : false;
    safeUrl = (parsed?.cleanExternalUrl || rawUrl || (rawVideoId ? `https://www.youtube.com/watch?v=${rawVideoId}` : '')).replace(/"/g, '&quot;');

    if (platform === 'direct') {
      innerMediaHtml = `<video src="${safeUrl}" controls playsinline preload="metadata" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;background:#000;"></video>`;
    } else if (parsed && parsed.canEmbedDirectly && parsed.embedUrl) {
      innerMediaHtml = `<iframe src="${parsed.embedUrl}" title="${safeTitle}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    } else {
      innerMediaHtml = `<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;gap:12px;background:var(--color-surface-2);">
        <p style="margin:0;font-size:0.875rem;color:var(--color-text-secondary);">${platformName} video is ready to watch.</p>
        <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:8px 16px;background:var(--color-accent);color:var(--color-text-inverse);border-radius:6px;font-size:0.8125rem;font-weight:600;text-decoration:none;">Open ${platformName} Video ↗</a>
      </div>`;
    }
  }

  const verticalStyles = isVertical
    ? ' style="aspect-ratio: 9/16; max-width: 360px; margin: 0 auto;"'
    : '';

  if (isEditMode) {
    return `<div class="video-lesson-block video-lesson-edit" contenteditable="false" data-video-lesson="true" data-video-id="${videoId}" data-url="${safeUrl}" data-title="${safeTitle}" data-start="${startTime}" data-platform="${platform}">
  <div class="video-lesson-header">
    <div class="video-lesson-info-left">
      <span class="video-lesson-badge">${platformName} Lesson</span>
      <strong class="video-lesson-title">${safeTitle}</strong>
    </div>
    <div class="video-lesson-tools">
      <button type="button" class="video-lesson-open-link" data-action="popout-video" data-url="${safeUrl}" title="Watch in floating companion window with your full login session">
        <span>Pop-out</span>
      </button>
      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="video-lesson-open-link" title="Open ${platformName} directly in browser or app">
        <span>Open ${platformName}</span>
      </a>
      <button type="button" class="video-lesson-action-btn" data-action="focus-view" data-video-id="${videoId}" data-url="${safeUrl}" data-title="${safeTitle}" data-start="${startTime}" data-platform="${platform}" title="Open Focus View in Focus Space">
        Focus View
      </button>
      <button type="button" class="video-lesson-tool-btn" data-action="move-up-video" title="Move Video Up">↑</button>
      <button type="button" class="video-lesson-tool-btn" data-action="move-down-video" title="Move Video Down">↓</button>
      <button type="button" class="video-lesson-tool-btn" data-action="edit-video" title="Edit Video Title or URL">Edit</button>
      <button type="button" class="video-lesson-tool-btn video-lesson-tool-danger" data-action="delete-video" title="Delete Video Lesson">✕</button>
    </div>
  </div>
  <div class="video-lesson-frame-wrap"${verticalStyles}>
    ${innerMediaHtml}
  </div>
  <div class="video-lesson-sub-hint">
    <span>If playback is restricted by the video creator, click <strong>Pop-out</strong> or <strong>Open ${platformName}</strong> above to watch.</span>
  </div>
</div>`;
  }

  // Reader / Book Mode
  const actionButtonHtml = isFocusSpace
    ? `<button type="button" class="video-lesson-action-btn" data-action="switch-target" title="Switch focus target">
        <span>Switch Target</span>
      </button>`
    : `<button type="button" class="video-lesson-action-btn" data-action="focus-view" data-video-id="${videoId}" data-url="${safeUrl}" data-title="${safeTitle}" data-start="${startTime}" data-platform="${platform}" title="Open Focus View in Focus Space">
        <span>Focus View</span>
      </button>`;

  return `<div class="video-lesson-block video-lesson-reader" contenteditable="false" data-video-lesson="true" data-video-id="${videoId}" data-url="${safeUrl}" data-title="${safeTitle}" data-start="${startTime}" data-platform="${platform}">
  <div class="video-lesson-header">
    <div class="video-lesson-info-left">
      <span class="video-lesson-badge">${platformName} Lesson</span>
      <h3 class="video-lesson-title">${safeTitle}</h3>
    </div>
    <div class="video-lesson-tools">
      ${actionButtonHtml}
      <button type="button" class="video-lesson-open-link" data-action="popout-video" data-url="${safeUrl}" title="Watch in floating companion window with your full login session">
        <span>Pop-out</span>
      </button>
      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="video-lesson-open-link" title="Open ${platformName} directly in browser or app">
        <span>Open ${platformName}</span>
      </a>
      <button type="button" class="video-lesson-open-link" data-action="edit-video" data-url="${safeUrl}" data-title="${safeTitle}" data-video-id="${videoId}" title="Edit video link and lesson name">
        <span>Edit</span>
      </button>
    </div>
  </div>
  <div class="video-lesson-frame-wrap"${verticalStyles}>
    ${innerMediaHtml}
  </div>
  <div class="video-lesson-sub-hint">
    <span>If playback is restricted by the video creator, click <strong>Pop-out</strong> or <strong>Open ${platformName}</strong> above to watch.</span>
  </div>
</div>`;
}

/**
 * Cleans, deduplicates, and transforms all video lesson blocks in an HTML string.
 * Automatically upgrades any legacy fallback blocks to playable direct iframes.
 */
export function transformVideoLessonsInHtml(
  html: string,
  isEditMode: boolean,
  isFocusSpace: boolean = false,
  overrideTitle?: string
): string {
  if (!html) return '';

  // 1. Transform markdown custom block: :::video-lesson{id="..." url="..." title="..." start="..." platform="..."}:::
  const result = html.replace(
    /:::video-lesson\{([^}]+)\}:::/g,
    (_, attrsStr) => {
      const idMatch = attrsStr.match(/id="([^"]+)"/);
      const urlMatch = attrsStr.match(/url="([^"]+)"/);
      const titleMatch = attrsStr.match(/title="([^"]+)"/);
      const startMatch = attrsStr.match(/start="([^"]+)"/);
      const platformMatch = attrsStr.match(/platform="([^"]+)"/);

      const videoId = idMatch ? idMatch[1] : '';
      if (!videoId) return '';

      return generateVideoBlockHtml({
        videoId,
        url: urlMatch ? urlMatch[1] : `https://www.youtube.com/watch?v=${videoId}`,
        title: overrideTitle || (titleMatch ? titleMatch[1] : 'Video Lesson'),
        startTime: startMatch ? parseInt(startMatch[1], 10) : 0,
        platform: platformMatch ? platformMatch[1] : undefined,
        isEditMode,
        isFocusSpace,
      });
    }
  );

  // 2. Client-side DOMParser pass for rich transformation & fallback recovery
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(result, 'text/html');
      const seenVideoKeys = new Set<string>();

      const blocks = Array.from(doc.querySelectorAll<HTMLElement>('.video-lesson-block, [data-video-lesson="true"]'));
      blocks.forEach((block) => {
        let videoId = block.getAttribute('data-video-id') || '';
        let url = block.getAttribute('data-url') || '';
        const title = overrideTitle || block.getAttribute('data-title') || 'Video Lesson';
        const startTime = parseInt(block.getAttribute('data-start') || '0', 10);
        let platform = block.getAttribute('data-platform') || undefined;

        // If block has a fallback link inside, recover the URL from it
        if (!url) {
          const innerLink = block.querySelector<HTMLAnchorElement>('a[href]');
          if (innerLink && innerLink.href) {
            url = innerLink.href;
          }
        }

        // Recover YouTube videoId if url was stored
        const yt = extractYouTubeVideoDetails(url) || extractYouTubeVideoDetails(videoId);
        if (yt) {
          videoId = yt.videoId;
          platform = 'youtube';
          if (!url || url.includes('custom-')) {
            url = yt.isShorts ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`;
          }
        }

        const dedupeKey = videoId || url;
        if (!dedupeKey || seenVideoKeys.has(dedupeKey)) {
          block.remove();
          return;
        }

        seenVideoKeys.add(dedupeKey);

        // Remove any immediate sibling orphaned .video-lesson-frame-wrap or iframes
        let sib = block.nextElementSibling;
        while (
          sib &&
          (sib.classList.contains('video-lesson-frame-wrap') ||
            sib.tagName === 'IFRAME' ||
            sib.tagName === 'VIDEO' ||
            (sib.querySelector && sib.querySelector('iframe, video')))
        ) {
          const toRemove = sib;
          sib = sib.nextElementSibling;
          toRemove.remove();
        }

        const newHtml = generateVideoBlockHtml({
          videoId,
          url,
          title,
          startTime,
          platform,
          isEditMode,
          isFocusSpace,
        });

        const temp = doc.createElement('div');
        temp.innerHTML = newHtml;
        if (temp.firstElementChild) {
          block.replaceWith(temp.firstElementChild);
        }
      });

      return doc.body.innerHTML;
    } catch {
      // Fallback below
    }
  }

  return result;
}

/**
 * Sanitizes and deduplicates document content.
 */
export function cleanDocumentContent(content: string): string {
  return stripAndRecoverHtmlComments(content || '');
}
