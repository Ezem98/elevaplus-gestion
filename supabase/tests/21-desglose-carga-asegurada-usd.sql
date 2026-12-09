-- 21-desglose-carga-asegurada-usd.sql: renglones sin precio, carga asegurada en U$S y gasoil premium
begin;
select plan(10);

select has_column('public', 'servicios', 'desglose', 'servicios tiene la columna desglose');
select col_type_is('public', 'servicios', 'desglose', 'text[]', 'servicios.desglose es text[]');
select has_column('public', 'servicios', 'carga_asegurada_usd', 'servicios tiene la columna carga_asegurada_usd');
select has_column('public', 'empresa', 'carga_asegurada_usd', 'empresa tiene la columna carga_asegurada_usd');
select has_column('public', 'parametros_cotizador', 'precio_gasoil_premium', 'parametros_cotizador tiene precio_gasoil_premium');

update public.empresa set carga_asegurada_usd = 50000 where id = 1;

create temp table _pres_creados (caso text, id uuid);
grant all on _pres_creados to authenticated;

select public.como_oficina();

insert into _pres_creados
select 'con_datos', (public.crear_presupuesto(
  jsonb_build_object('prospecto_nombre', 'TEST-PGTAP-Desglose-1'),
  jsonb_build_array(jsonb_build_object(
    'tipo', 'traslado',
    'monto', 900000,
    'desglose', jsonb_build_array('Camión plancha con malacate', '  ', ' Carga y descarga '),
    'carga_asegurada_usd', 80000
  ))
)).id;

insert into _pres_creados
select 'por_defecto', (public.crear_presupuesto(
  jsonb_build_object('prospecto_nombre', 'TEST-PGTAP-Desglose-2'),
  jsonb_build_array(
    jsonb_build_object('tipo', 'traslado', 'monto', 10000),
    jsonb_build_object('tipo', 'otro', 'monto', 10000)
  )
)).id;

insert into _pres_creados
select 'vaciado', (public.crear_presupuesto(
  jsonb_build_object('prospecto_nombre', 'TEST-PGTAP-Desglose-3'),
  jsonb_build_array(jsonb_build_object('tipo', 'traslado', 'monto', 10000, 'carga_asegurada_usd', null))
)).id;

reset role;

select is(
  (select desglose from public.servicios where presupuesto_id = (select id from _pres_creados where caso = 'con_datos')),
  array['Camión plancha con malacate', 'Carga y descarga']::text[],
  'guarda el desglose en orden, recortado y sin renglones vacíos'
);

select is(
  (select carga_asegurada_usd from public.servicios where presupuesto_id = (select id from _pres_creados where caso = 'con_datos')),
  80000::numeric(14,2),
  'guarda el valor de carga asegurada recibido'
);

select is(
  (select carga_asegurada_usd from public.servicios where presupuesto_id = (select id from _pres_creados where caso = 'por_defecto') and tipo = 'traslado'),
  50000::numeric(14,2),
  'un traslado sin valor copia el de empresa'
);

select is(
  (select carga_asegurada_usd from public.servicios where presupuesto_id = (select id from _pres_creados where caso = 'por_defecto') and tipo = 'otro'),
  null::numeric(14,2),
  'un ítem que no es traslado no copia el valor de empresa'
);

select is(
  (select carga_asegurada_usd from public.servicios where presupuesto_id = (select id from _pres_creados where caso = 'vaciado')),
  null::numeric(14,2),
  'si el valor viene vacío, el traslado queda sin carga asegurada en U$S'
);

select * from finish();
rollback;
