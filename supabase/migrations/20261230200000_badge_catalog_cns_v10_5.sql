-- Badge catalog gaps closed from CNS v10.5 (approved by Pepper 30 Dec 2026).
-- Adds missing rows only. Never updates or removes an existing badge assignment.
insert into public.pj_product_food_badge_assignments(product_id,badge_code,source_version)
select p.id,v.badge_code,'CNS v10.5'
from (values
('stanky-honey-mango-habanero','food_fruit'),
('stanky-honey-mango-habanero','food_caribbean'),
('stanky-honey-mango-habanero','food_taco'),
('stanky-honey-mango-habanero','food_mexican'),
('stanky-honey-mango-habanero','food_seafood'),
('sweet-gs-smoked-cheddar-pretzels-spicy','food_snacks'),
('sweet-gs-smoked-cheddar-pretzels-spicy','food_bbq'),
('sweet-gs-smoked-cheddar-pretzels-sourdough','food_bbq')
) v(slug,badge_code)
join public.pj_products p on p.cns_slug=v.slug
on conflict(product_id,badge_code) do nothing;

insert into public.pj_milestone_qualifying_products(product_id,cns_slug,qualifying_category,evidence_source)
select p.id,p.cns_slug,'HOT SAUCE','cns_category'
from public.pj_products p where p.cns_slug='stanky-honey-mango-habanero'
on conflict(product_id) do nothing;
