import { useEffect, useRef, useState } from "react";
import { ExternalLink, Music2, Video } from "lucide-react";

interface QuestionMediaPlayerProps {
  videoUrl?: string;
  audioUrl?: string;
  videoPlayCount?: number;
  audioPlayCount?: number;
  onVideoPlay?: () => void;
  onVideoFocus?: () => void;
  onAudioPlay?: () => void;
}

interface YouTubePlayerStateEvent {
  data: number;
}

interface YouTubePlayerErrorEvent {
  data: number;
}

interface YouTubePlayerInstance {
  destroy: () => void;
}

interface YouTubeApi {
  PlayerState: { PLAYING: number };
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: () => void;
        onStateChange: (event: YouTubePlayerStateEvent) => void;
        onError: (event: YouTubePlayerErrorEvent) => void;
      };
    },
  ) => YouTubePlayerInstance;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<YouTubeApi> | undefined;

const loadYouTubeApi = (): Promise<YouTubeApi> => {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!youtubeApiPromise) {
    youtubeApiPromise = new Promise<YouTubeApi>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("YouTube player could not load")), 15_000);
      const previousReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        try { previousReady?.(); } catch { /* ignore other page callback errors */ }
        if (window.YT?.Player) {
          window.clearTimeout(timeout);
          resolve(window.YT);
        } else {
          reject(new Error("YouTube player is unavailable"));
        }
      };

      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        script.async = true;
        script.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("YouTube player could not load"));
        };
        document.head.appendChild(script);
      }
    });
  }
  return youtubeApiPromise;
};

const getYouTubeVideoId = (value?: string) => {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (!["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) return null;
    const path = url.pathname.split("/").filter(Boolean);
    const id = url.searchParams.get("v") || (path[0] === "watch" ? null : path.at(-1));
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
};

export const isYouTubeQuestionVideo = (url?: string) => Boolean(getYouTubeVideoId(url));

export const QuestionMediaPlayer = ({
  videoUrl,
  audioUrl,
  videoPlayCount = 0,
  audioPlayCount = 0,
  onVideoPlay,
  onVideoFocus,
  onAudioPlay,
}: QuestionMediaPlayerProps) => {
  const playerMountRef = useRef<HTMLDivElement>(null);
  const onVideoPlayRef = useRef(onVideoPlay);
  const [useIframeFallback, setUseIframeFallback] = useState(false);
  const [playerLoading, setPlayerLoading] = useState(Boolean(videoUrl));
  const videoId = getYouTubeVideoId(videoUrl);

  useEffect(() => {
    onVideoPlayRef.current = onVideoPlay;
  }, [onVideoPlay]);

  useEffect(() => {
    if (!videoId || !playerMountRef.current) return;
    let disposed = false;
    let player: YouTubePlayerInstance | undefined;
    setUseIframeFallback(false);
    setPlayerLoading(true);

    void loadYouTubeApi()
      .then((youtube) => {
        if (disposed || !playerMountRef.current) return;
        let previousStableState = -1;
        player = new youtube.Player(playerMountRef.current, {
          videoId,
          playerVars: {
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => { if (!disposed) setPlayerLoading(false); },
            onError: () => {
              if (!disposed) {
                player?.destroy();
                player = undefined;
                setUseIframeFallback(true);
                setPlayerLoading(false);
              }
            },
            onStateChange: (event) => {
              const isPlaying = event.data === youtube.PlayerState.PLAYING;
              if (isPlaying) {
                if (previousStableState === -1 || previousStableState === 0 || previousStableState === 2) {
                  onVideoPlayRef.current?.();
                }
                previousStableState = youtube.PlayerState.PLAYING;
              } else if (event.data !== 3) {
                // Ignore BUFFERING so a network hiccup is not counted as another play.
                previousStableState = event.data === 5 ? -1 : event.data;
              }
            },
          },
        });
      })
      .catch((error) => {
        console.warn("Question video player API failed; using the standard player", error);
        if (!disposed) {
          setUseIframeFallback(true);
          setPlayerLoading(false);
        }
      });

    return () => {
      disposed = true;
      player?.destroy();
    };
  }, [videoId]);

  if (!videoUrl && !audioUrl) return null;

  return (
    <section className="space-y-4 rounded-xl border bg-muted/20 p-3 sm:p-4" aria-label="Question audio and video">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold sm:text-base">
        {videoUrl ? <Video className="h-4 w-4 text-primary" aria-hidden="true" /> : <Music2 className="h-4 w-4 text-primary" aria-hidden="true" />}
          Watch or listen before answering
        </h3>
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {videoUrl && <span className="rounded-full border bg-background px-2 py-1">Video plays: {videoPlayCount}</span>}
          {audioUrl && <span className="rounded-full border bg-background px-2 py-1">Audio plays: {audioPlayCount}</span>}
        </div>
      </div>

      {videoUrl && (videoId ? (
        <div className="space-y-2">
          <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black" onFocusCapture={onVideoFocus}>
            {useIframeFallback ? (
              <iframe
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&rel=0`}
                title="Question video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            ) : <div ref={playerMountRef} className="h-full w-full" />}
            {playerLoading && !useIframeFallback && <div className="absolute inset-0 flex items-center justify-center bg-black text-sm text-white/80" role="status">Loading video player…</div>}
          </div>
          <p className="text-xs text-muted-foreground">Each time the video starts or resumes, the play count is saved with your attempt.</p>
        </div>
      ) : (
        <a className="flex min-h-12 items-center justify-center gap-2 rounded-lg border bg-background px-3 text-sm font-medium text-primary underline-offset-4 hover:underline" href={videoUrl} target="_blank" rel="noreferrer">
          This video link cannot be embedded. Open it on YouTube <ExternalLink className="h-4 w-4" />
        </a>
      ))}

      {audioUrl && (
        <div className="space-y-2 rounded-lg border bg-background p-3">
          <div className="flex items-center gap-2 text-sm font-medium"><Music2 className="h-4 w-4 text-primary" />Question audio</div>
          <audio aria-label="Question audio playback" controls preload="metadata" src={audioUrl} className="w-full" onPlay={onAudioPlay}>
            Your browser does not support audio playback. Try another browser or device.
          </audio>
          <p className="text-xs text-muted-foreground">Playback starts are counted and saved with your attempt.</p>
        </div>
      )}
    </section>
  );
};
