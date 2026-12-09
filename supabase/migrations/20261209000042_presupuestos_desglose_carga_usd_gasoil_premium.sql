-- ELEVAPLUS Gestión — 0042 Desglose sin precio, carga asegurada en U$S y gasoil premium
-- 1. servicios.desglose: renglones informativos del ítem (cómo se hace, qué se usa), sin precio.
--    El precio sigue siendo el monto del ítem (total por todo el servicio).
-- 2. servicios.carga_asegurada_usd: valor de la carga asegurada en dólares (dato informativo
--    para el cliente; no suma al monto ni al IVA). Distinto de seguro_importe (lo que cobra la aseguradora).
-- 3. empresa.carga_asegurada_usd: valor por defecto, se edita en Configuración.
-- 4. parametros_cotizador.precio_gasoil_premium: referencia, igual que precio_gasoil (no entra en la fórmula).
-- 5. _insertar_un_servicio guarda los dos campos. Si un traslado no trae carga_asegurada_usd
--    (por ejemplo, desde Chimuelo), copia el de empresa. Si lo trae vacío, queda sin valor.

alter table public.servicios
  add column if not exists desglose text[],
  add column if not exists carga_asegurada_usd numeric(14,2);

alter table public.servicios
  drop constraint if exists servicios_desglose_max_renglones,
  add constraint servicios_desglose_max_renglones
    check (desglose is null or cardinality(desglose) <= 50);

alter table public.servicios
  drop constraint if exists servicios_carga_asegurada_usd_positiva,
  add constraint servicios_carga_asegurada_usd_positiva
    check (carga_asegurada_usd is null or carga_asegurada_usd > 0);

alter table public.empresa
  add column if not exists carga_asegurada_usd numeric(14,2);

alter table public.empresa
  drop constraint if exists empresa_carga_asegurada_usd_positiva,
  add constraint empresa_carga_asegurada_usd_positiva
    check (carga_asegurada_usd is null or carga_asegurada_usd > 0);

grant select, update on table public.empresa to authenticated, service_role;

alter table public.parametros_cotizador
  add column if not exists precio_gasoil_premium numeric(12,2);

create or replace function public._insertar_un_servicio(
  p_presupuesto_id uuid,
  p_cliente_id uuid,
  p_datos jsonb
) returns public.servicios
language plpgsql security definer set search_path = public as $$
declare
  v_serv public.servicios%rowtype;
  v_tipo public.tipo_servicio;
  v_cliente_id uuid;
  v_presupuesto_id uuid;
  v_moneda text;
  v_fecha_prog date;
  v_alq_desde date;
  v_seguro_importe numeric(14,2);
  v_monto_seguro numeric(14,2);
  v_aplica_iva boolean;
  v_direccion_trabajo text;
  v_localidad_trabajo text;
  v_trabajo_a_realizar text;
  v_fecha_inicio timestamptz;
  v_fecha_fin timestamptz;
  v_hora_prog time;
  v_desglose text[];
  v_carga_asegurada_usd numeric(14,2);
begin
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
    raise exception 'Los datos del servicio deben ser un objeto JSON';
  end if;

  v_tipo := (p_datos->>'tipo')::public.tipo_servicio;
  if v_tipo is null then
    raise exception 'Debe especificar el tipo de servicio';
  end if;

  v_cliente_id := coalesce(p_cliente_id, nullif(p_datos->>'cliente_id', '')::uuid);
  v_presupuesto_id := coalesce(p_presupuesto_id, nullif(p_datos->>'presupuesto_id', '')::uuid);
  v_moneda := coalesce(nullif(trim(p_datos->>'moneda'), ''), 'ARS');
  v_fecha_prog := coalesce(
    nullif(p_datos->>'fecha_programada', '')::date,
    nullif(p_datos->>'fecha', '')::date
  );
  v_aplica_iva := coalesce((p_datos->>'aplica_iva')::boolean, true);

  v_seguro_importe := nullif(p_datos->>'seguro_importe', '')::numeric;
  if v_tipo = 'traslado' and v_seguro_importe is not null then
    if v_aplica_iva then
      v_monto_seguro := round(v_seguro_importe / 1.21, 2);
    else
      v_monto_seguro := v_seguro_importe;
    end if;
  else
    v_seguro_importe := null;
    v_monto_seguro := null;
  end if;

  if v_tipo = 'alquiler_periodo' and p_datos ? 'alquiler' and p_datos->'alquiler' is not null and jsonb_typeof(p_datos->'alquiler') = 'object' then
    v_alq_desde := (p_datos->'alquiler'->>'fecha_desde')::date;
    v_fecha_prog := coalesce(v_fecha_prog, v_alq_desde);
  end if;

  -- Validar paradas antes de insertar el servicio
  if p_datos ? 'paradas' and p_datos->'paradas' is not null and jsonb_typeof(p_datos->'paradas') = 'array' and jsonb_array_length(p_datos->'paradas') > 0 then
    if v_tipo <> 'traslado' then
      raise exception 'Solo los traslados pueden tener paradas';
    end if;

    if exists (
      select 1
      from jsonb_array_elements(p_datos->'paradas') elem
      where nullif(trim(elem->>'direccion'), '') is null
    ) then
      raise exception 'Cada parada necesita una dirección';
    end if;
  end if;

  v_direccion_trabajo := coalesce(
    nullif(trim(p_datos->>'direccion_trabajo'), ''),
    nullif(trim(p_datos->>'direccion'), '')
  );
  v_localidad_trabajo := coalesce(
    nullif(trim(p_datos->>'localidad_trabajo'), ''),
    nullif(trim(p_datos->>'localidad'), '')
  );
  v_trabajo_a_realizar := nullif(trim(p_datos->>'trabajo_a_realizar'), '');

  -- Desglose: renglones de texto sin precio, en el orden recibido, sin vacíos
  if p_datos ? 'desglose' and jsonb_typeof(p_datos->'desglose') = 'array' then
    select array_agg(trim(t.val) order by t.ord)
    into v_desglose
    from jsonb_array_elements_text(p_datos->'desglose') with ordinality as t(val, ord)
    where nullif(trim(t.val), '') is not null;
  end if;

  -- Carga asegurada en U$S: la recibida; si un traslado no la trae, la de empresa
  if p_datos ? 'carga_asegurada_usd' then
    v_carga_asegurada_usd := nullif(p_datos->>'carga_asegurada_usd', '')::numeric;
  elsif v_tipo = 'traslado' then
    select carga_asegurada_usd into v_carga_asegurada_usd from public.empresa where id = 1;
  end if;

  v_hora_prog := coalesce(nullif(p_datos->>'hora_programada', '')::time, nullif(p_datos->>'hora', '')::time);
  v_fecha_inicio := nullif(p_datos->>'fecha_inicio', '')::timestamptz;
  v_fecha_fin := nullif(p_datos->>'fecha_fin', '')::timestamptz;

  -- Si es servicio realizado y no vienen fechas explícitas, inferir fecha_inicio y fecha_fin a partir de fecha_prog
  if v_fecha_inicio is null and v_fecha_prog is not null and coalesce((p_datos->>'es_realizado')::boolean, false) then
    v_fecha_inicio := (v_fecha_prog::text || ' ' || coalesce(to_char(v_hora_prog, 'HH24:MI:SS'), '12:00:00') || '-03')::timestamptz;
    v_fecha_fin := coalesce(v_fecha_fin, v_fecha_inicio);
  end if;

  insert into public.servicios (
    presupuesto_id,
    cliente_id,
    tipo,
    descripcion,
    monto,
    seguro_importe,
    monto_seguro,
    moneda,
    monto_moneda,
    cotizacion,
    aplica_iva,
    nocturno,
    origen,
    destino,
    km,
    ida_y_vuelta,
    fecha_programada,
    hora_programada,
    fecha_inicio,
    fecha_fin,
    maquina_id,
    vehiculo_id,
    direccion_trabajo,
    localidad_trabajo,
    trabajo_a_realizar,
    desglose,
    carga_asegurada_usd,
    estado,
    creado_por
  ) values (
    v_presupuesto_id,
    v_cliente_id,
    v_tipo,
    nullif(trim(p_datos->>'descripcion'), ''),
    nullif(p_datos->>'monto', '')::numeric,
    v_seguro_importe,
    v_monto_seguro,
    v_moneda,
    nullif(p_datos->>'monto_moneda', '')::numeric,
    nullif(p_datos->>'cotizacion', '')::numeric,
    v_aplica_iva,
    coalesce((p_datos->>'nocturno')::boolean, false),
    nullif(trim(p_datos->>'origen'), ''),
    nullif(trim(p_datos->>'destino'), ''),
    nullif(p_datos->>'km', '')::numeric,
    coalesce((p_datos->>'ida_y_vuelta')::boolean, false),
    v_fecha_prog,
    v_hora_prog,
    v_fecha_inicio,
    v_fecha_fin,
    nullif(p_datos->>'maquina_id', '')::uuid,
    nullif(p_datos->>'vehiculo_id', '')::uuid,
    v_direccion_trabajo,
    v_localidad_trabajo,
    v_trabajo_a_realizar,
    v_desglose,
    v_carga_asegurada_usd,
    'consulta',
    auth.uid()
  ) returning * into v_serv;

  -- Si es alquiler_periodo y contiene objeto de alquiler
  if v_tipo = 'alquiler_periodo' and p_datos ? 'alquiler' and p_datos->'alquiler' is not null and jsonb_typeof(p_datos->'alquiler') = 'object' then
    insert into public.alquileres (
      servicio_id,
      fecha_desde,
      fecha_hasta,
      unidad,
      cantidad,
      precio_unidad
    ) values (
      v_serv.id,
      (p_datos->'alquiler'->>'fecha_desde')::date,
      (p_datos->'alquiler'->>'fecha_hasta')::date,
      coalesce((p_datos->'alquiler'->>'unidad')::public.unidad_alquiler, 'dia'::public.unidad_alquiler),
      coalesce((p_datos->'alquiler'->>'cantidad')::int, 1),
      (p_datos->'alquiler'->>'precio_unidad')::numeric
    );
  end if;

  -- Si el ítem contiene paradas (recorrido)
  if p_datos ? 'paradas' and p_datos->'paradas' is not null and jsonb_typeof(p_datos->'paradas') = 'array' and jsonb_array_length(p_datos->'paradas') > 0 then
    insert into public.paradas (
      servicio_id,
      orden,
      direccion,
      localidad,
      carga,
      carga_desde,
      estado,
      notas
    )
    select
      v_serv.id,
      elem.ord::int,
      trim(elem.val ->> 'direccion'),
      nullif(trim(elem.val ->> 'localidad'), ''),
      nullif(trim(elem.val ->> 'carga'), ''),
      coalesce((elem.val ->> 'carga_desde')::public.carga_desde, 'origen'::public.carga_desde),
      'pendiente'::public.estado_parada,
      nullif(trim(elem.val ->> 'notas'), '')
    from jsonb_array_elements(p_datos->'paradas') with ordinality as elem(val, ord);
  end if;

  return v_serv;
end $$;

revoke execute on function public._insertar_un_servicio(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public._insertar_un_servicio(uuid, uuid, jsonb) to service_role;
