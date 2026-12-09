#!/usr/bin/env python3
"""
Builds the WineGuru blog from the Markdown files in this folder.

    python3 blog-src/build.py

Each article is a .md file with a small header:

    ---
    title: What is tannin in wine?
    description: One or two sentences for Google and link previews (about 150 characters).
    slug: what-is-tannin-in-wine
    date: 2026-12-09
    updated: 2026-12-09          (optional)
    category: Taste
    photo: black-tea             (img/blog/<photo>.jpg, 1200×750)
    photo_alt: A cup of strong black tea
    lesson: Tannin | Why some reds dry your mouth
    ---

Writes blog/<slug>/index.html, blog/index.html, blog/feed.xml, sitemap.xml,
robots.txt, and the latest three articles into index.html (between the
blog:start and blog:end markers). Files starting with _ are skipped (drafts).
"""
import datetime as dt
import html
import json
import math
import pathlib
import re

import markdown

SITE = 'https://wineguru.blog'
ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'blog-src'
OUT = ROOT / 'blog'
MONTHS = 'January February March April May June July August September October November December'.split()


def esc(s):
    return html.escape(str(s), quote=True)


def nice_date(d):
    return f'{d.day} {MONTHS[d.month - 1]} {d.year}'


def read(path):
    raw = path.read_text(encoding='utf-8')
    m = re.match(r'^---\n(.*?)\n---\n(.*)$', raw, re.S)
    if not m:
        raise SystemExit(f'{path.name}: missing the --- header')
    meta = {}
    for line in m.group(1).splitlines():
        if line.strip():
            k, _, v = line.partition(':')
            meta[k.strip()] = v.split('  (')[0].strip()
    for key in ('title', 'description', 'slug', 'date', 'category', 'photo', 'photo_alt'):
        if not meta.get(key):
            raise SystemExit(f'{path.name}: "{key}" is missing')
    if not re.fullmatch(r'[a-z0-9-]+', meta['slug']):
        raise SystemExit(f'{path.name}: slug must be lowercase letters, numbers and hyphens')
    if len(meta['description']) > 170:
        print(f'  note: {path.name} description is {len(meta["description"])} characters (Google shows about 155)')
    if not (ROOT / 'img/blog' / f'{meta["photo"]}.jpg').exists():
        raise SystemExit(f'{path.name}: img/blog/{meta["photo"]}.jpg not found')
    body = m.group(2)
    for bad in ('—', ';'):
        for n, line in enumerate(body.splitlines(), 1):
            if bad in line and not line.lstrip().startswith(('<', '|')):
                print(f'  style: {path.name} line {n} has "{bad}" (house style: no em dashes or semicolons)')
    meta['date'] = dt.date.fromisoformat(meta['date'])
    meta['updated'] = dt.date.fromisoformat(meta['updated']) if meta.get('updated') else meta['date']
    words = len(re.findall(r'\w+', body))
    meta['minutes'] = max(1, math.ceil(words / 220))
    meta['html'] = markdown.markdown(body, extensions=['extra', 'sane_lists'])
    meta['url'] = f'/blog/{meta["slug"]}/'
    return meta


HEAD = '''<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="canonical" href="{canonical}">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="WineGuru">
<meta property="og:title" content="{og_title}">
<meta property="og:description" content="{description}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1E1813">
<link rel="icon" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="WineGuru blog" href="/blog/feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/blog/blog.css">
{schema}
</head>
<body>
<header class="top">
  <div class="wrap">
    <a class="brand" href="/" aria-label="WineGuru home">
      <svg width="24" height="31" viewBox="0 0 200 260" aria-hidden="true"><path d="M36 20 H164 C164 100 140 150 100 150 C60 150 36 100 36 20 Z" fill="rgba(255,255,255,.07)"/><path d="M44 80 H156 C156 120 132 150 100 150 C68 150 44 120 44 80 Z" fill="#9B2F3E"/><path d="M36 20 H164 C164 100 140 150 100 150 C60 150 36 100 36 20 Z" fill="none" stroke="#FBF7EE" stroke-width="10" stroke-linejoin="round"/><path d="M100 150 V236 M64 240 H136" stroke="#FBF7EE" stroke-width="10" stroke-linecap="round" fill="none"/></svg>
      <span>WineGuru</span>
    </a>
    <nav class="links" aria-label="Main"><a href="/#lessons">Lessons</a><a href="/blog/">Blog</a><a href="/#faq">FAQ</a></nav>
    <a class="btn cream" href="mailto:hello@wineguru.blog?subject=Early%20access">Get early access</a>
  </div>
</header>
'''

FOOT = '''
<footer>
  <div class="wrap">
    <div class="cols">
      <div class="about"><a class="brand" href="/">WineGuru</a><div>Learn wine in two minutes a day.</div></div>
      <nav aria-label="App"><h4>App</h4><a href="/#lessons">Lessons</a><a href="/#how">How it works</a><a href="/#faq">FAQ</a></nav>
      <nav aria-label="Read"><h4>Read</h4><a href="/blog/">Blog</a><a href="/blog/feed.xml">RSS feed</a></nav>
      <nav aria-label="Legal"><h4>Legal</h4><a href="/privacy/">Privacy policy</a><a href="/terms/">Terms of use</a><a href="mailto:hello@wineguru.blog">hello@wineguru.blog</a></nav>
    </div>
    <div class="fine">WineGuru · Jonas von Hertzen, Finland · 18+ only. Please enjoy wine responsibly.</div>
  </div>
</footer>
</body>
</html>
'''


def schema(obj):
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False) + '</script>'


def card(a, level='h3'):
    return (
        f'<a class="post-card" href="{a["url"]}">'
        f'<img src="/img/blog/{a["photo"]}.jpg" alt="" width="1200" height="750" loading="lazy">'
        f'<div><small>{esc(a["category"])} · {a["minutes"]} min read</small>'
        f'<{level}>{esc(a["title"])}</{level}><p>{esc(a["description"])}</p></div></a>'
    )


def article_page(a, others):
    canonical = SITE + a['url']
    image = f'{SITE}/img/blog/{a["photo"]}.jpg'
    data = [
        {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            'headline': a['title'],
            'description': a['description'],
            'image': image,
            'datePublished': a['date'].isoformat(),
            'dateModified': a['updated'].isoformat(),
            'author': {'@type': 'Organization', 'name': 'WineGuru', 'url': SITE},
            'publisher': {'@type': 'Organization', 'name': 'WineGuru', 'logo': {'@type': 'ImageObject', 'url': f'{SITE}/apple-touch-icon.png'}},
            'mainEntityOfPage': canonical,
            'inLanguage': 'en-GB',
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            'itemListElement': [
                {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE + '/'},
                {'@type': 'ListItem', 'position': 2, 'name': 'Blog', 'item': SITE + '/blog/'},
                {'@type': 'ListItem', 'position': 3, 'name': a['title'], 'item': canonical},
            ],
        },
    ]
    head = HEAD.format(
        title=esc(f'{a["title"]} · WineGuru'),
        description=esc(a['description']),
        canonical=canonical,
        og_type='article',
        og_title=esc(a['title']),
        image=image,
        schema='\n'.join(schema(d) for d in data),
    )
    lesson = ''
    if a.get('lesson'):
        subject, _, title = (x.strip() for x in a['lesson'].partition('|'))
        lesson = (
            '<aside class="lesson-box">'
            '<span class="eyebrow">Learn it in two minutes</span>'
            f'<h2>{esc(title or subject)}</h2>'
            f'<p>This article has a matching lesson in WineGuru: <strong>{esc(subject)}</strong>. '
            'Real photos, a few quick questions and one thing to try at your next dinner.</p>'
            '<a class="btn cream" href="mailto:hello@wineguru.blog?subject=Early%20access">Get early access</a>'
            '<p class="small">Coming soon to iPhone. Your first lesson is free.</p>'
            '</aside>'
        )
    related = sorted(others, key=lambda o: (o['category'] != a['category'], -o['date'].toordinal()))[:3]
    more = ''
    if related:
        more = '<section class="more wrap"><h2>Keep reading</h2><div class="posts">' + ''.join(card(o) for o in related) + '</div></section>'
    updated = f' · Updated {nice_date(a["updated"])}' if a['updated'] != a['date'] else ''
    return (
        head
        + '<main>'
        + '<article class="post">'
        + '<div class="wrap narrow">'
        + f'<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/blog/">Blog</a> / <span>{esc(a["category"])}</span></nav>'
        + f'<h1>{esc(a["title"])}</h1>'
        + f'<p class="meta"><time datetime="{a["date"].isoformat()}">{nice_date(a["date"])}</time>{updated} · {a["minutes"]} min read</p>'
        + '</div>'
        + f'<figure class="hero-img wrap"><img src="/img/blog/{a["photo"]}.jpg" alt="{esc(a["photo_alt"])}" width="1200" height="750"></figure>'
        + f'<div class="wrap narrow prose">{a["html"]}{lesson}</div>'
        + '</article>'
        + more
        + '</main>'
        + FOOT
    )


def index_page(articles):
    canonical = SITE + '/blog/'
    data = {
        '@context': 'https://schema.org',
        '@type': 'Blog',
        'name': 'The WineGuru blog',
        'url': canonical,
        'inLanguage': 'en-GB',
        'blogPost': [{'@type': 'BlogPosting', 'headline': a['title'], 'url': SITE + a['url'], 'datePublished': a['date'].isoformat()} for a in articles],
    }
    head = HEAD.format(
        title='The WineGuru blog · Wine, made simple',
        description=esc('Short, friendly guides to wine: how it tastes, what to order, what to pair it with and how to serve it. From the makers of WineGuru.'),
        canonical=canonical,
        og_type='website',
        og_title='The WineGuru blog',
        image=f'{SITE}/img/blog/{articles[0]["photo"]}.jpg' if articles else f'{SITE}/img/home.jpg',
        schema=schema(data),
    )
    cats = sorted({a['category'] for a in articles})
    chips = ''.join(f'<span>{esc(c)}</span>' for c in cats)
    return (
        head
        + '<main class="wrap blog-index">'
        + '<header class="head"><span class="eyebrow">The blog</span><h1>Wine, made simple</h1>'
        + '<p>Short, friendly guides to how wine tastes, what to order and how to enjoy it more. No snobbery, no exams.</p>'
        + f'<div class="chips">{chips}</div></header>'
        + '<div class="posts">' + ''.join(card(a, 'h2') for a in articles) + '</div>'
        + '</main>'
        + FOOT
    )


def feed(articles):
    items = ''.join(
        f'<item><title>{esc(a["title"])}</title><link>{SITE}{a["url"]}</link><guid>{SITE}{a["url"]}</guid>'
        f'<pubDate>{dt.datetime.combine(a["date"], dt.time(8)).strftime("%a, %d %b %Y %H:%M:%S +0000")}</pubDate>'
        f'<description>{esc(a["description"])}</description></item>'
        for a in articles
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>'
        f'<title>The WineGuru blog</title><link>{SITE}/blog/</link>'
        '<description>Short, friendly guides to wine.</description><language>en-gb</language>'
        f'{items}</channel></rss>\n'
    )


def sitemap(articles):
    today = max([a['updated'] for a in articles], default=dt.date.today())
    pages = [('/', today), ('/blog/', today), ('/privacy/', None), ('/terms/', None)]
    pages += [(a['url'], a['updated']) for a in articles]
    rows = ''.join(
        f'<url><loc>{SITE}{p}</loc>' + (f'<lastmod>{d.isoformat()}</lastmod>' if d else '') + '</url>'
        for p, d in pages
    )
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{rows}</urlset>\n'


def landing(articles):
    path = ROOT / 'index.html'
    page = path.read_text(encoding='utf-8')
    start, end = '<!-- blog:start -->', '<!-- blog:end -->'
    if start not in page:
        return
    block = '<div class="posts">' + ''.join(card(a) for a in articles[:3]) + '</div>'
    page = re.sub(re.escape(start) + '.*?' + re.escape(end), start + block + end, page, flags=re.S)
    path.write_text(page, encoding='utf-8')


def main():
    articles = sorted((read(p) for p in SRC.glob('*.md') if not p.name.startswith('_')), key=lambda a: (a['date'], a.get('order', '0'), a['slug']), reverse=True)
    slugs = [a['slug'] for a in articles]
    if len(set(slugs)) != len(slugs):
        raise SystemExit('Two articles share a slug')
    OUT.mkdir(exist_ok=True)
    # Remove pages for articles that no longer exist.
    for d in OUT.iterdir():
        if d.is_dir() and d.name not in slugs:
            for f in d.iterdir():
                f.unlink()
            d.rmdir()
    for a in articles:
        (OUT / a['slug']).mkdir(exist_ok=True)
        (OUT / a['slug'] / 'index.html').write_text(article_page(a, [o for o in articles if o is not a]), encoding='utf-8')
    (OUT / 'index.html').write_text(index_page(articles), encoding='utf-8')
    (OUT / 'feed.xml').write_text(feed(articles), encoding='utf-8')
    (ROOT / 'sitemap.xml').write_text(sitemap(articles), encoding='utf-8')
    (ROOT / 'robots.txt').write_text(f'User-agent: *\nDisallow: /admin/\nDisallow: /blog-src/\n\nSitemap: {SITE}/sitemap.xml\n', encoding='utf-8')
    landing(articles)
    print(f'Built {len(articles)} article(s): ' + ', '.join(slugs))


if __name__ == '__main__':
    main()
