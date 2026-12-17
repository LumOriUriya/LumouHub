-- 2026-12-17: Uriya asked to drop the simple jewelry site from the landing page (the luxury one stays).
delete from lumou_hub.sites
where id = 'jewels-simple' or url like 'https://lumoriuriya.github.io/JewelsSimplePOC%';
select id, title, url from lumou_hub.sites order by sort;
