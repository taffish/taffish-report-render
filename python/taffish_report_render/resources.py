"""Document-scoped, content-addressed image reuse. Never rewrite child documents."""
import hashlib
import re


def share(sections, slides):
    by_uri = {}

    def image(match):
        uri = match.group(2)
        if uri in by_uri:
            return match.group(1) + 'data-trr-src="' + by_uri[uri] + '"'
        ref = "trr:" + hashlib.sha256(uri.encode("ascii")).hexdigest()
        by_uri[uri] = ref
        return match.group(0) + ' data-trr-key="' + ref + '"'

    sections = [re.sub(r'(<img\b[^>]*?\s)src="(data:image/[^"]+)"', image, item) for item in sections]
    for component in slides.get("components", {}).values():
        for lang, uri in component.get("images", {}).items():
            component["images"][lang] = by_uri.get(uri, uri)
    return sections, slides
