# Sources and attribution

All links checked or retrieved on 7 October 2026. This is a derived research starter; none of the publishers endorses its filtering, mappings or conclusions.

## ESCO
European Commission, ESCO classification v1.2.0, English CSV package. Official source and original archive hash are recorded in download_manifest.json. Changes: select ISCO 25 occupations, exclude SEO/web content management, retain linked skill rows/source relations, retain supporting taxonomy ancestors and derive label aliases. See https://esco.ec.europa.eu/en/use-esco/download and reuse guidance at https://esco.ec.europa.eu/en/about-esco/faq?page=1 . ESCO classification reuse is permitted under the Commission reuse policy; the API software licence is a different matter. Keep this attribution when redistributing derived data.

## O*NET
This package includes information from the O*NET 30.3 Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ . O*NET is a trademark of USDOL/ETA. The starter modifies the data by selecting computing occupation codes and associated rows and converting tab-delimited text to CSV. USDOL/ETA has not approved, endorsed or tested these modifications. See https://www.onetcenter.org/license_db.html and the version-specific dictionary https://www.onetcenter.org/dictionary/30.3/text/ .

## GeoNames
GeoNames Sri Lanka postal data from https://download.geonames.org/export/zip/LK.zip . Credit GeoNames: https://www.geonames.org/ . Retain GeoNames_readme.txt and its CC BY terms. Changes: UTF-8 TSV converted to CSV with named columns; LK records only. Approximate coordinates; no accuracy guarantee. The exact country-only source snapshot is included for reproducibility.

## SkillSpan
Zhang, Mike; Jensen, Kristian Nørgaard; Sonniks, Sif Dam; and Plank, Barbara. 2022. SkillSpan: Hard and Soft Skill Extraction from English Job Postings. NAACL, pp. 4962–4984. https://aclanthology.org/2022.naacl-main.366/ . Author repository: https://github.com/kris927b/SkillSpan . The exact commit is pinned in download_manifest.json. MIT licence copied in SkillSpan_LICENSE.txt. Changes: only records whose source is tech are retained; original token labels and split assignment preserved. No claim is made that job-ad training scores measure student-profile performance.

## Reports and learning resources
Only report metadata, links and limited descriptions are packaged; the SLASSCOM report PDF and course content are not redistributed. local_report_register.csv distinguishes acquired/verified sources from unavailable reports. Resource-to-skill mappings are project-created and pending CGU review. Prices are intentionally unknown. Cite the original provider and record later content/version changes.
