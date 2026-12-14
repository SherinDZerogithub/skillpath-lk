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
Only report metadata, links and limited descriptions are packaged; the SLASSCOM report PDF and course content are not redistributed. local_report_register.csv distinguishes acquired/verified sources from unavailable reports. Resource-to-skill mappings are project-created; see "Learning resources" below for their approval status. Prices are intentionally unknown. Cite the original provider and record later content/version changes.

## Official earnings benchmark (data/reference/labour/lk_earnings_benchmark_2022.csv)
Department of Labour, Sri Lanka. Annual Survey of Private and Semi-Government Sector Employment 2022, Tables 7.1 (p. 52) and 7.2 (p. 54). https://labourdept.gov.lk/wp-content/uploads/2025/07/Annual-Survey-of-Private-and-Semi-Government-Sector-Employment-2022.pdf . The PDF's SHA-256 was checked against external_sources.csv on 14 December 2026. Only three mean monthly nominal earnings figures are copied (ICT sector, Professionals, all employees), with their male and female averages; the PDF is not bundled. The survey defines earnings as gross remuneration, including allowances. These are sector and occupation-group averages, never job-title salaries. Confirm the redistribution terms with the Department before publishing the dataset.

## TechWolf skill-extraction evaluation sets (downloaded to data/external, not bundled)
Hugging Face datasets TechWolf/skill-extraction-tech, TechWolf/skill-extraction-house, TechWolf/skill-extraction-techwolf and TechWolf/Synthetic-ESCO-skill-sentences, CC BY 4.0 (dataset cards, checked 10 December 2026). Labels are ESCO **v1.1.0** preferred labels; ml/eval_techwolf.py maps them to the project's ESCO v1.2.0 subset and reports labels it cannot map. tech and house each have a test split (1.2K / 891 rows) and a validation split (293 / 231 rows); techwolf has a test split only (588 rows); the synthetic set is a single 138,260-row file. Use them for evaluation and report them as job-ad results, never as student results. Cite:
* Decorte, J.-J., Van Hautte, J., Deleu, J., Develder, C. and Demeester, T. 2022. Design of negative sampling strategies for distantly supervised skill extraction. RecSys-in-HR 2022, CEUR-WS Vol. 3218. (tech, house)
* Decorte, J.-J., Verlinden, S., Van Hautte, J., Deleu, J., Develder, C. and Demeester, T. 2023. Extreme multi-label skill extraction training using large language models. arXiv:2307.10778. (techwolf, synthetic)
* Zhang et al. 2022 (SkillSpan, above), whose TECH and HOUSE sentences the tech/house sets extend.

## Learning resources (data/curated/learning_resources.csv)
197 skill-to-page links for 147 ESCO skills across the 10 target careers. Only titles, providers and links are stored; no course content is copied. Mappings are project-created. The first 109 (LR001-LR109) were approved by the Career Guidance Unit on 11 December 2026 and load as approved; the 88 added on 14 December 2026 (LR110-LR197) were approved by the project team, not yet by the CGU, and also load as approved. `price` 0 means free to read online when drafted; blank means not checked, and the app then shows no price, never "Free". `page_checked` is set only by `python -m scripts.check_resource_links --write` (or by hand after opening the page).

## Prerequisites, target careers and ESCO–O*NET mapping (data/curated/)
`prerequisites.csv` (51 learn-before edges between ESCO skills, each citing ACM/IEEE CS2023 or a similar source),
`target_careers.csv` and `esco_onet_mapping.csv` are project-created and were approved by the Career Guidance Unit on
11 December 2026. The O*NET links are "related occupational evidence", not exact equivalents; the app says so next to
every O*NET figure and credits the O*NET 30.3 Database (USDOL/ETA, CC BY 4.0).
