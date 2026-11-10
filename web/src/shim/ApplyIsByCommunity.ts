// Browser shim for `src/utils/Lyrics/Applyer/Credits/ApplyIsByCommunity.tsx`.
//
// The original credits a community sync's maker and uploader, with Spicetify
// tooltips. The API asks clients to show that credit for `spicy_lyrics` syncs,
// so this renders the same markup (and so the same `.SongInfo` styling) without
// the Spicetify runtime: a plain link to each contributor's profile.
//
// `fetch.ts` maps the API's `UploadAttribution` onto the engine's
// `TTMLUploadMetadata` and `spicy_lyrics` onto `source: "spl"`.

interface Contributor {
  id?: string;
  username?: string;
  avatar?: string;
  url?: string;
}

function profileUrl(who: Contributor): string | null {
  if (typeof who.url === "string" && who.url.startsWith("https://")) return who.url;
  if (who.id) return `https://spicylyrics.org/uid/${encodeURIComponent(who.id)}`;
  return null;
}

// Same markup as the original (the credits CSS keys on these classes), with
// a plain link in place of the Spicetify button and tooltip.
function profileSection(type: "Maker" | "Uploader", label: string, who: Contributor): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.classList.add(type);

  const url = profileUrl(who);
  const profile = document.createElement(url ? "a" : "span");
  profile.classList.add("song-info-profile-section");
  if (url && profile instanceof HTMLAnchorElement) {
    profile.href = url;
    profile.target = "_blank";
    profile.rel = "noopener noreferrer";
  }

  if (who.avatar) {
    const img = document.createElement("img");
    img.src = who.avatar;
    img.alt = ""; // the name is right beside it
    img.onerror = () => {
      img.style.display = "none";
    };
    profile.appendChild(img);
  }

  const role = document.createElement("span");
  role.classList.add("SongInfoRole");
  role.textContent = label;
  const name = document.createElement("span");
  name.classList.add("SongInfoName");
  name.textContent = `@${who.username ?? ""}`;
  profile.append(role, " ", name);

  wrapper.appendChild(profile);
  return wrapper;
}

export function ApplyIsByCommunity(data: any, container: HTMLElement): void {
  if (!container || data?.source !== "spl") return;

  const info = document.createElement("div");
  info.classList.add("SongInfo");

  const note = document.createElement("span");
  note.classList.add("SongInfoNote");
  note.textContent = "These lyrics have been provided by our community";
  const lead = document.createElement("span");
  lead.classList.add("SongInfoLead");
  lead.textContent = "Community lyrics";
  info.append(note, lead);

  const maker: Contributor | undefined = data.TTMLUploadMetadata?.Maker;
  const uploader: Contributor | undefined = data.TTMLUploadMetadata?.Uploader;
  if (maker?.username) info.appendChild(profileSection("Maker", "Made by", maker));
  if (uploader?.username) {
    info.appendChild(profileSection("Uploader", maker?.username ? "Uploaded by" : "Made by", uploader));
  }

  container.appendChild(info);
}

export function CleanUpIsByCommunity(): void {
  /* nothing to tear down: no listeners or tooltips are attached */
}
