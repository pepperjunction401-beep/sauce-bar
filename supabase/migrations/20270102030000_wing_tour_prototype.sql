-- Owner-only Wing Tour prototype. No browser access: RLS on, no policies, no client grants.
-- All reads and writes go through the pj-wing-tour edge function's owner check.
create table public.pj_wing_stops(
 slug text primary key check (slug ~ '^[a-z0-9-]+$'),
 name text not null, address text not null, town text not null, state text not null check (state in ('RI','MA')),
 lat double precision, lng double precision,
 phone text, instagram text, coupon_rule text,
 roaming boolean not null default false, active boolean not null default true,
 created_at timestamptz not null default now(),
 check (roaming or (lat is not null and lng is not null))
);
create table public.pj_wing_visits(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 stop_slug text not null references public.pj_wing_stops(slug),
 checked_in_at timestamptz not null default now(),
 location_verified boolean not null default false,
 distance_ft integer, accuracy_ft integer,
 card jsonb not null default '{}'::jsonb,
 notes text not null default '' check (char_length(notes)<=2000),
 score integer check (score between 70 and 100),
 grade text check (grade in ('C','C+','B','B+','A','A+')),
 updated_at timestamptz not null default now(),
 unique(user_id,stop_slug)
);
create index pj_wing_visits_stop_idx on public.pj_wing_visits(stop_slug);
alter table public.pj_wing_stops enable row level security;
alter table public.pj_wing_visits enable row level security;
revoke all on public.pj_wing_stops, public.pj_wing_visits from public, anon, authenticated;
grant select on public.pj_wing_stops to service_role;
grant select,insert,update,delete on public.pj_wing_visits to service_role;

insert into public.pj_wing_stops(slug,name,address,town,state,lat,lng,phone,instagram,coupon_rule,roaming) values
('boomerangs-roadhouse','Boomerangs Roadhouse','293 Providence St','West Warwick','RI',41.71258,-71.50641,'401-615-1100','boomerangs_roadhouse',null,false),
('pub-at-2-mile-corner','The Pub at 2 Mile Corner','10 Maple Ave','Middletown','RI',41.51623,-71.30138,'401-846-1236','thepub2mile',null,false),
('bricks-bbq','Bricks BBQ @ Artisan Bites','1375 Park Ave #4','Cranston','RI',41.78436,-71.45932,'401-361-6969','bricksbbq','Wednesday to Sunday, 11am to 7pm only',false),
('roam-restaurant','Roam Restaurant','224 Atwells Ave','Providence','RI',41.82333,-71.42537,'401-856-9787','roampvd','Includes choice of one flavor',false),
('grainsleys','Grainsley''s Kitchen + Drinks','745 West Shore Rd','Warwick','RI',41.72406,-71.38293,'401-737-4992','grainsleys',null,false),
('tomasellis-at-rosario','Tomaselli''s at Rosario','17 Rosario Dr','Providence','RI',41.80556,-71.46232,'401-464-4435','tomasellisrestaurant',null,false),
('the-food-shack','The Food Shack','1130 Aquidneck Ave','Middletown','RI',41.51863,-71.28365,'401-847-9283','401FoodShack',null,false),
('phoenix-restaurant','Phoenix Restaurant and Lounge','961 Dyer Ave','Cranston','RI',41.78446,-71.45764,'401-680-2184','phoenixri_2025',null,false),
('tavern-12','Tavern 12','2299 Post Rd','Warwick','RI',41.71965,-71.44326,'401-490-2620','tavern12ri',null,false),
('5-herb-pizza','5-Herb Pizza','1463 Atwood Ave','Johnston','RI',41.82132,-71.49749,'401-944-4500','5herbpizzari',null,false),
('napha-thai-kitchen','Napha Thai Kitchen','120 W Main Rd','Middletown','RI',41.50889,-71.30222,'401-841-5560','napha_thaikitchen',null,false),
('kourys-tavern','Koury''s Tavern','80 Manville Hill Rd','Cumberland','RI',41.97614,-71.46402,'401-658-2591','kourystavern',null,false),
('effies-pizza-and-pub','Effie''s Pizza and Pub','567 South County Trail','Exeter','RI',41.52746,-71.55220,'401-294-9767','EFFIESTWISTEDPIZZAANDPUB',null,false),
('the-78-pub','The 78 Pub @ This Guy''s Pizza','80 Greenville Ave','Johnston','RI',41.83329,-71.47535,'401-228-8188','thisguyspizza',null,false),
('johnny-boy','Johnny Boy','529 Warwick Ave','Warwick','RI',41.76161,-71.40506,'401-537-7290','johnnyboyri','Monday to Thursday only',false),
('la-eskina','La Eskina Gastronomia Mexikana','407 Laurel Hill Ave','Cranston','RI',41.80462,-71.45208,'401-919-5265','laeskina407','Monday to Thursday only',false),
('canned-heat','Canned Heat Craft Beer Co.','52 Ferry St','Fall River','MA',41.70142,-71.16841,null,'cannedheatcraftbeer','Includes choice of 1 sauce',false),
('cadys-tavern','Cady''s Tavern','2168 Putnam Pike','Chepachet','RI',41.91939,-71.75711,'401-568-4102','cadystavern',null,false),
('pub-594','Pub 594','594 Reservoir Ave','Cranston','RI',41.78262,-71.43888,'401-785-0681','pub594cranston',null,false),
('island-house','Island House Grill and Bar','32 Spruce St','Providence','RI',41.82403,-71.42443,'401-654-5229','islandhousebargrill',null,false),
('great-northern-bbq','Great Northern BBQ','9 Parade St','Providence','RI',41.81603,-71.43347,'401-421-1513','greatnorthernbbqco','Cannot be combined with any other promo',false),
('narragansett-brewery','Narragansett Brewery','271 Tockwotton St','Providence','RI',41.81852,-71.39042,'401-437-8970','gansettbeer_taproom',null,false),
('bistro-locale','Bistro Locale','600 George Washington Hwy','Lincoln','RI',41.93475,-71.48731,'401-475-1400','bistro.locale','Thursday 3pm to 9pm, Friday and Saturday 3pm to 10pm only',false),
('picassos-pub','Picasso''s Pub','2323 Warwick Ave','Warwick','RI',41.71332,-71.39949,'401-739-5050','picassoswarwick',null,false),
('the-bad-bird','The Bad Bird','Food truck','On the move','RI',null,null,null,'thebadbirdtruck','Take-out only. Check Instagram for where they''ll be',true),
('pizza-j','Pizza J','967 Westminster St','Providence','RI',41.81751,-71.42438,'401-632-0555','pizzajpvd',null,false),
('401-wingz','401 WingZ','800 Oaklawn Ave','Cranston','RI',41.75011,-71.47754,'401-679-9464','401wingzinc','Tuesday to Thursday only',false),
('the-surf-shack','The Surf Shack','83 Narragansett Ave','Narragansett','RI',41.43348,-71.46326,'401-642-5900','thesurfshackgansett',null,false),
('laineys-kitchen','Lainey''s Kitchen at McT''s Tavern','940 Mendon Rd','Cumberland','RI',41.92779,-71.41998,'401-475-4422','laineys_mcts',null,false),
('angle-tree-brewery','Angle Tree Brewery','45 Elm St','North Attleboro','MA',41.98152,-71.33081,'508-316-3544','angletreebrew',null,false),
('cluck-house','Cluck House','515 Thames St','Newport','RI',41.47893,-71.31440,'401-399-7845','cluckhousenewport',null,false),
('shake-and-speare','Shake & Speare','255 Weybosset St','Providence','RI',41.82103,-71.41315,'401-272-2112','theeshakenspeare',null,false),
('mcbrides-pub','McBride''s Pub','161 Wayland Ave','Providence','RI',41.82894,-71.38802,'401-751-3000','mcbridespub',null,false),
('boon-street-market','Boon Street Market','145 Boon St','Narragansett','RI',41.42598,-71.46039,'401-742-4698','boonstreetmarket',null,false),
('sport-and-leisure','Sport and Leisure EG','219 Main St','East Greenwich','RI',41.66089,-71.45021,'401-397-0438','sportandleisureeg',null,false),
('julians','Julian''s','318 Broadway','Providence','RI',41.81991,-71.42819,'401-861-1770','julianspvd','After 5pm only',false),
('sixes-and-sevens','Sixes & Sevens Bar & Food Joint','7 South 6th St','New Bedford','MA',41.63373,-70.92769,'774-202-6086','sixesandsevensbar',null,false),
('west-passage-brewing','West Passage Brewing Co.','7835 Post Rd','North Kingstown','RI',41.58508,-71.45918,'401-661-9662','westpassagebrewing',null,false),
('bravo-brewing','Bravo Brewing Co.','75 Pascoag Main St','Pascoag','RI',41.95631,-71.70173,'401-710-4242','bravobrewingcompany',null,false),
('high-motor','High Motor Bar & Grille','342 East Ave','Pawtucket','RI',41.86948,-71.38685,'401-424-9977','highmotorgrille',null,false),
('chubs-blue-pig-bbq','Chub''s Blue Pig BBQ','68 Union St','Attleboro','MA',41.94204,-71.28234,'774-203-3515','chubsbluepigbbq',null,false);
