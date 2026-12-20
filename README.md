# brunataekni.is

Vefur Brunatækni, byggður með Jekyll og hýstur á GitHub Pages.

- Síður: ein HTML-skrá per slóð (sama slóð og á gamla WordPress-vefnum).
- Haus og fótur: `_includes/header.html`, `_includes/footer.html`.
- Valmynd: `_data/nav.yml`. Símanúmer og netföng: `_data/company.yml`.
- Útlit: `assets/css/site.css`. Myndir: `assets/img/`.

Skoða vefinn á eigin vél: `jekyll serve` og opna http://localhost:4000/brunataekni/.

Fyrir opnun á brunataekni.is: í `_config.yml` setja `baseurl: ""` og `preview: false`, og bæta við `CNAME`-skrá með `brunataekni.is`.
