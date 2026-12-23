// Portal content. Links that change often (videos) come from the API;
// these are the stable ones. Edit here, push, and the site rebuilds.

export const brand = {
  name: 'NuRenaissance',
  tagline: 'Artist-first media infrastructure',
};

export const playlists = {
  interview: {
    label: 'Latest interview',
    id: 'PLVprhlbgSo1vN-wkuvFDjabBQ85XURyTd',
  },
  music: {
    label: 'Latest music video',
    id: 'PLVprhlbgSo1sfS02MFZbi3t7pCJkoy9rd',
  },
};

export const playlistUrl = (id) => `https://www.youtube.com/playlist?list=${id}`;

// App pages.
export const hubLinks = [
  { label: 'Services', href: '/services', icon: 'services' },
  { label: 'Directory', href: '/apps/nudirectory', icon: 'directory' },
  { label: 'Certified', href: '/play', icon: 'certified' },
];

export const socials = [
  { label: 'Website', href: 'https://www.nrnszn.com', icon: 'web' },
  { label: 'Instagram', href: 'https://www.instagram.com/nrnszn', icon: 'instagram' },
  { label: 'Threads', href: 'https://www.threads.com/@nrnszn', icon: 'threads' },
  { label: 'TikTok', href: 'https://www.tiktok.com/@nrnszn', icon: 'tiktok' },
  { label: 'YouTube', href: 'https://www.youtube.com/@nrnszn', icon: 'youtube' },
  { label: 'Facebook', href: 'https://www.facebook.com/nrnszn.media', icon: 'facebook' },
  { label: 'Spotify', href: 'https://open.spotify.com/artist/7J3k9Mh4BwhV1A9QOLvbOz', icon: 'spotify' },
  { label: 'Apple Music', href: 'https://music.apple.com/us/artist/nurenaissance/1504794182', icon: 'applemusic' },
  { label: 'SoundCloud', href: 'https://soundcloud.com/nrnszn', icon: 'soundcloud' },
  { label: 'Bandcamp', href: 'https://nrnszn.bandcamp.com/', icon: 'bandcamp' },
];

export const footerLinks = [
  { label: 'About', href: '/about' },
  { label: 'Privacy', href: '/privacy-policy' },
];
