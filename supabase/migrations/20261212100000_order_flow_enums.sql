-- Nieuwe orderstappen en meldingstypes. Apart van de rest, omdat Postgres
-- nieuwe enumwaarden pas na een commit laat gebruiken.
--
-- Weergave: ingediend = Aangevraagd, goedgekeurd = Bevestigd.
alter type public.order_status add value if not exists 'in_productie' after 'goedgekeurd';
alter type public.order_status add value if not exists 'onderweg' after 'in_productie';
alter type public.order_status add value if not exists 'geleverd' after 'onderweg';

alter type public.notification_type add value if not exists 'order_status';
alter type public.notification_type add value if not exists 'order_message';
