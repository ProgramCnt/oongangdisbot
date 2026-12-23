type ChzzkResponse = {
  content?: {
    data?: Array<{
      channelId?: string;
      liveId?: number | string;
      liveTitle?: string;
    }>;
    page?: { next?: string };
  };
};

export type ChzzkLive = {
  id: string;
  title: string | undefined;
  url: string;
};

export async function getChzzkLive(
  channelId: string,
  clientId: string,
  clientSecret: string,
): Promise<ChzzkLive | undefined> {
  let next: string | undefined;

  do {
    const url = new URL('https://openapi.chzzk.naver.com/open/v1/lives');
    url.search = new URLSearchParams({ size: '20', ...(next ? { next } : {}) }).toString();
    const response = await fetch(url, {
      headers: { 'Client-Id': clientId, 'Client-Secret': clientSecret },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`치지직 라이브 상태 조회 실패: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as ChzzkResponse;
    const live = payload.content?.data?.find((item) => item.channelId === channelId);
    if (live?.liveId != null) {
      return {
        id: String(live.liveId),
        title: live.liveTitle,
        url: `https://chzzk.naver.com/live/${channelId}`,
      };
    }
    next = payload.content?.page?.next;
  } while (next);

  return undefined;
}

type YouTubePlaylistResponse = {
  items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
};

type YouTubeUploadResponse = {
  items?: Array<{ contentDetails?: { videoId?: string } }>;
};

type YouTubeVideoResponse = {
  items?: Array<{
    id?: string;
    snippet?: { title?: string };
    status?: { privacyStatus?: string };
    liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string };
  }>;
};

export type YouTubeVideo = {
  id: string;
  title: string | undefined;
  url: string;
};

async function getJson<T>(url: URL): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    throw new Error(`YouTube API 조회 실패: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

export async function getYouTubeUploads(channelId: string, apiKey: string): Promise<YouTubeVideo[]> {
  const channelsUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
  channelsUrl.search = new URLSearchParams({ part: 'contentDetails', id: channelId, key: apiKey }).toString();
  const channel = await getJson<YouTubePlaylistResponse>(channelsUrl);
  const uploadsPlaylistId = channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylistId) throw new Error('YouTube 업로드 재생목록을 찾지 못했습니다.');

  const playlistUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
  playlistUrl.search = new URLSearchParams({
    part: 'contentDetails',
    playlistId: uploadsPlaylistId,
    maxResults: '25',
    key: apiKey,
  }).toString();
  const uploads = await getJson<YouTubeUploadResponse>(playlistUrl);
  const ids = uploads.items?.flatMap((item) => (item.contentDetails?.videoId ? [item.contentDetails.videoId] : [])) ?? [];
  if (ids.length === 0) return [];

  const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  videosUrl.search = new URLSearchParams({
    part: 'snippet,status,liveStreamingDetails',
    id: ids.join(','),
    key: apiKey,
  }).toString();
  const videos = await getJson<YouTubeVideoResponse>(videosUrl);

  return (videos.items ?? []).flatMap((video) => {
    if (!video.id || video.status?.privacyStatus !== 'public') return [];
    // 라이브 시작은 유튜브 업로드 공지가 아니다. 다시보기 포함 여부도 미정이므로 제외한다.
    if (video.liveStreamingDetails != null) return [];
    return [{ id: video.id, title: video.snippet?.title, url: `https://www.youtube.com/watch?v=${video.id}` }];
  });
}
