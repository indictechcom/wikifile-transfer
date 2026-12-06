export function nameInitials(name) {
  const parts = name.split(" ");
  if (parts.length === 1) {
    return `${parts[0][0]}`;
  } else if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`;
  }
  return "";
}

export function properCase(str) {
  return str
    .toLowerCase()
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function parseSourceUrl(url) {
  try {
    if (typeof url !== "string") {
      throw new Error("Invalid URL");
    }

    let normalizedUrl = url.trim();
    if (/^https?%3A/i.test(normalizedUrl)) {
      normalizedUrl = decodeURIComponent(normalizedUrl);
    }

    const match = normalizedUrl.match(
      /^(?:https?:\/\/)?([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-z0-9]+)\.org\/wiki\/([^?#]+)/i
    );
    if (!match) {
      throw new Error("URL pattern does not match");
    }

    const srcLang = match[1].toLowerCase();
    const srcProject = match[2].toLowerCase();
    const srcFileName = decodeURIComponent(match[3]).split("/").pop().trim();

    if (!srcFileName) {
      throw new Error("Missing file name");
    }

    return { srcLang, srcProject, srcFileName };
  } catch (error) {
    return false;
  }
}
