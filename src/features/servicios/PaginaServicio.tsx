import { Aviso } from "@/components/ui/Aviso";
import { BarraAcciones } from "@/components/ui/BarraAcciones";
import { Boton } from "@/components/ui/Boton";
import { Entrada, Etiqueta, Selector } from "@/components/ui/Campo";
import { ChipEstado, ChipEstadoParada, ChipNocturno, ChipCargaAsegurada } from "@/components/ui/Chip";
import { EncabezadoPagina } from "@/components/ui/EncabezadoPagina";
import { EntradaMonto } from "@/components/ui/EntradaMonto";
import {
  LineaTiempo,
  type EventoLineaTiempo,
} from "@/components/ui/LineaTiempo";
import { Tarjeta } from "@/components/ui/Tarjeta";
import { useAuth } from "@/features/auth/AuthProvider";
import { FormularioCobro } from "@/features/cobros/FormularioCobro";
import { useRealtime } from "@/hooks/use-realtime";
import {
  calcularCantidadAlquiler,
  calcularDiasAlquiler,
  calcularRangoRenovacion,
} from "@/lib/alquiler";
import {
  formatearDolares,
  formatearFecha,
  formatearMontoEntrada,
  formatearNumeroFactura,
  formatearPesos,
  proximoCuartoDeHora,
} from "@/lib/formato";
import { supabase } from "@/lib/supabase";
import type {
  Alquiler,
  EstadoCobro,
  EstadoServicio,
  MedioPago,
  Servicio,
  ServicioChofer,
  TipoMaquina,
  UnidadAlquiler,
} from "@/lib/tipos";
import {
  ETIQUETA_MEDIO_PAGO,
  ETIQUETA_TIPO,
  ETIQUETA_TIPO_MAQUINA,
  formatearUnidadPlural,
} from "@/lib/tipos";
import { ArrowRight, FileText, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

interface CobroAplicadoItem {
  monto: number;
  cobros: {
    fecha: string;
    medio: MedioPago;
    estado: EstadoCobro;
    referencia: string | null;
  } | null;
}

interface AdjuntoItem {
  id: string;
  storage_path: string;
  tipo: string;
  created_at: string;
  urlFirmada: string;
  nombreArchivo: string;
  esImagen: boolean;
}

function esExtensionImagen(path: string): boolean {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return ["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"].includes(
    extension,
  );
}

function obtenerNombreArchivo(storagePath: string): string {
  const base = storagePath.split("/").pop() ?? storagePath;
  return base.replace(/^\d+-/, "") || base;
}

function formatearDuracion(inicioIso: string, finIso: string): string {
  const inicio = new Date(inicioIso).getTime();
  const fin = new Date(finIso).getTime();
  const diffMin = Math.max(0, Math.round((fin - inicio) / (1000 * 60)));
  const horas = Math.floor(diffMin / 60);
  const min = diffMin % 60;

  if (horas === 0) {
    return `${min} min`;
  }
  if (min === 0) {
    return `${horas} h`;
  }
  return `${horas} h ${min} min`;
}

export function PaginaServicio() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { session, perfil } = useAuth();

  const [servicio, setServicio] = useState<Servicio | null>(null);
  const [eventos, setEventos] = useState<EventoLineaTiempo[]>([]);
  const [choferes, setChoferes] = useState<ServicioChofer[]>([]);
  const [adjuntos, setAdjuntos] = useState<AdjuntoItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorEstado, setErrorEstado] = useState<string | null>(null);

  const [mostrarProgramar, setMostrarProgramar] = useState(false);
  const [guardandoProg, setGuardandoProg] = useState(false);
  const [mostrarCobro, setMostrarCobro] = useState(
    () => searchParams.get("cobrar") === "1",
  );
  const [cobrosAplicados, setCobrosAplicados] = useState<CobroAplicadoItem[]>(
    [],
  );
  const [alquiler, setAlquiler] = useState<Alquiler | null>(null);

  // Estados de renovación
  const [servicioRenovado, setServicioRenovado] = useState<{
    id: string;
    numero: number;
  } | null>(null);
  const [servicioOriginal, setServicioOriginal] = useState<{
    id: string;
    numero: number;
  } | null>(null);

  // Estados de continuación / reprogramación de paradas
  const [servicioContinuacion, setServicioContinuacion] = useState<{
    id: string;
    numero: number;
  } | null>(null);
  const [servicioContinuacionDe, setServicioContinuacionDe] = useState<{
    id: string;
    numero: number;
  } | null>(null);
  const [reprogramando, setReprogramando] = useState(false);
  const [errorReprogramar, setErrorReprogramar] = useState<string | null>(null);

  const [mostrarRenovar, setMostrarRenovar] = useState(false);
  const [renvDesde, setRenvDesde] = useState("");
  const [renvHasta, setRenvHasta] = useState("");
  const [renvUnidad, setRenvUnidad] = useState<UnidadAlquiler>("dia");
  const [renvCantidad, setRenvCantidad] = useState<number>(1);
  const [renvPrecioUnidad, setRenvPrecioUnidad] = useState<number | null>(null);
  const [renvMonto, setRenvMonto] = useState<number | null>(null);
  const [renvCotizacion, setRenvCotizacion] = useState<number | null>(null);
  const [guardandoRenovacion, setGuardandoRenovacion] = useState(false);
  const [errorRenovacion, setErrorRenovacion] = useState<string | null>(null);

  const [creandoPresupuesto, setCreandoPresupuesto] = useState(false);
  const [errorPresupuesto, setErrorPresupuesto] = useState<string | null>(null);

  const [fechaProg, setFechaProg] = useState("");
  const [horaProg, setHoraProg] = useState("");
  const [vehiculoId, setVehiculoId] = useState("");
  const [maquinaId, setMaquinaId] = useState("");
  const [choferesSeleccionados, setChoferesSeleccionados] = useState<string[]>(
    [],
  );

  const [listaVehiculos, setListaVehiculos] = useState<
    { id: string; nombre: string }[]
  >([]);
  const [listaMaquinas, setListaMaquinas] = useState<
    { id: string; codigo_interno: string | null; tipo: TipoMaquina }[]
  >([]);
  const [listaChoferes, setListaChoferes] = useState<
    { id: string; nombre: string }[]
  >([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [subiendoArchivos, setSubiendoArchivos] = useState(false);
  const [errorAdjuntos, setErrorAdjuntos] = useState<string | null>(null);

  const cargarAdjuntos = useCallback(async (servicioId: string) => {
    const { data, error } = await supabase
      .from("adjuntos")
      .select("*")
      .eq("servicio_id", servicioId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error(
        "[PaginaServicio] Error al consultar tabla adjuntos (select):",
        error.message,
        error,
      );
      return [];
    }

    if (!data) return [];

    const items: AdjuntoItem[] = await Promise.all(
      data.map(async (a: any) => {
        const { data: urlData } = await supabase.storage
          .from("adjuntos")
          .createSignedUrl(a.storage_path, 3600);

        const nombre = obtenerNombreArchivo(a.storage_path);
        return {
          id: a.id,
          storage_path: a.storage_path,
          tipo: a.tipo,
          created_at: a.created_at,
          urlFirmada: urlData?.signedUrl ?? "",
          nombreArchivo: nombre,
          esImagen: esExtensionImagen(a.storage_path),
        };
      }),
    );

    return items;
  }, []);

  const cargarDatos = useCallback(
    async (mostrarSpinner = false) => {
      if (!id) return;
      if (mostrarSpinner) {
        setCargando(true);
      }
      const [
        { data: sData, error: sError },
        { data: eData },
        { data: scData },
        { data: caData },
        { data: alqData },
        adjuntosLista,
        { data: renvData },
        { data: contData },
      ] = await Promise.all([
        supabase
          .from("servicios")
          .select(
            "*, clientes!servicios_cliente_id_fkey(nombre, cuit, condicion_iva, telefono, email, direccion, localidad), vehiculos!servicios_vehiculo_id_fkey(nombre), maquinas!servicios_maquina_id_fkey(codigo_interno, tipo), facturas!servicios_factura_id_fkey(id, tipo, punto_venta, numero, fecha), presupuestos!servicios_presupuesto_id_fkey(id, numero), paradas!paradas_servicio_id_fkey(*)",
          )
          .eq("id", id)
          .single(),
        supabase
          .from("servicio_eventos")
          .select("*, perfiles(nombre)")
          .eq("servicio_id", id)
          .order("created_at", { ascending: true }),
        supabase
          .from("servicio_choferes")
          .select("chofer_id, perfiles(nombre)")
          .eq("servicio_id", id),
        supabase
          .from("cobro_aplicaciones")
          .select("monto, cobros(fecha, medio, estado, referencia)")
          .eq("servicio_id", id),
        supabase
          .from("alquileres")
          .select("*")
          .eq("servicio_id", id)
          .maybeSingle(),
        cargarAdjuntos(id),
        supabase
          .from("alquileres")
          .select(
            "servicio_id, fecha_desde, servicios!alquileres_servicio_id_fkey(id, numero)",
          )
          .eq("renovado_de", id)
          .order("fecha_desde", { ascending: false })
          .limit(1),
        supabase
          .from("servicios")
          .select("id, numero, estado")
          .eq("continuacion_de", id)
          .neq("estado", "cancelado")
          .maybeSingle(),
      ]);

      if (sError) {
        console.error(
          "[PaginaServicio] Error al consultar tabla servicios (select):",
          sError.message,
          sError,
        );
        setServicio(null);
        setCargando(false);
        return;
      }

      if (!sData) {
        console.warn(`[PaginaServicio] Servicio no encontrado (id: ${id}).`);
        setServicio(null);
        setCargando(false);
        return;
      }

      if (Array.isArray((sData as any).paradas)) {
        (sData as any).paradas.sort((a: any, b: any) => a.orden - b.orden);
      }

      setServicio(sData as Servicio);
      const alqObj = (alqData as Alquiler) ?? null;
      setAlquiler(alqObj);

      const primerRenv = Array.isArray(renvData) ? renvData[0] : null;
      if (primerRenv?.servicios) {
        setServicioRenovado(
          primerRenv.servicios as unknown as { id: string; numero: number },
        );
      } else {
        setServicioRenovado(null);
      }

      if (contData) {
        setServicioContinuacion(contData as { id: string; numero: number });
      } else {
        setServicioContinuacion(null);
      }

      if ((sData as any)?.continuacion_de) {
        const { data: origContData } = await supabase
          .from("servicios")
          .select("id, numero")
          .eq("id", (sData as any).continuacion_de)
          .maybeSingle();
        setServicioContinuacionDe(
          origContData ? (origContData as { id: string; numero: number }) : null,
        );
      } else {
        setServicioContinuacionDe(null);
      }

      if (alqObj?.renovado_de) {
        const { data: origData } = await supabase
          .from("servicios")
          .select("id, numero")
          .eq("id", alqObj.renovado_de)
          .maybeSingle();
        setServicioOriginal(
          origData ? (origData as { id: string; numero: number }) : null,
        );
      } else {
        setServicioOriginal(null);
      }

      setEventos(
        (eData ?? []).map((e: any) => {
          const esRetroactivo = e.nota?.includes("Carga retroactiva");
          let fechaTrabajo: string | null = null;
          if (esRetroactivo && sData) {
            if (e.estado_nuevo === "terminado") {
              fechaTrabajo =
                sData.fecha_fin || sData.fecha_inicio || sData.fecha_programada;
            } else {
              fechaTrabajo = sData.fecha_inicio || sData.fecha_programada;
            }
          }
          return {
            id: e.id,
            estado_nuevo: e.estado_nuevo,
            created_at: e.created_at,
            nombre_usuario: e.perfiles?.nombre ?? null,
            nota: e.nota ?? null,
            fecha_trabajo: fechaTrabajo,
            tiene_hora: Boolean(sData?.hora_programada),
          };
        }),
      );
      setChoferes((scData as unknown as ServicioChofer[]) ?? []);
      setCobrosAplicados((caData as any) ?? []);
      setAdjuntos(adjuntosLista);
      setCargando(false);
    },
    [id, cargarAdjuntos],
  );

  const cargar = useCallback(() => {
    return cargarDatos(false);
  }, [cargarDatos]);

  useEffect(() => {
    cargarDatos(true);
  }, [cargarDatos]);

  useRealtime(
    [
      "servicios",
      "servicio_eventos",
      "cobros",
      "cobro_aplicaciones",
      "adjuntos",
      "paradas",
    ],
    cargar,
  );

  useEffect(() => {
    Promise.all([
      supabase
        .from("vehiculos")
        .select("id, nombre")
        .eq("activo", true)
        .order("nombre"),
      supabase
        .from("maquinas")
        .select("id, codigo_interno, tipo")
        .eq("activo", true)
        .order("codigo_interno"),
      supabase
        .from("perfiles")
        .select("id, nombre")
        .eq("rol", "chofer")
        .eq("activo", true)
        .order("nombre"),
    ]).then(([vRes, mRes, cRes]) => {
      setListaVehiculos(vRes.data ?? []);
      setListaMaquinas((mRes.data as any) ?? []);
      setListaChoferes(cRes.data ?? []);
    });
  }, []);

  const abrirProgramar = () => {
    if (!servicio) return;
    if (servicio.fecha_programada) {
      setFechaProg(servicio.fecha_programada);
      setHoraProg(
        servicio.hora_programada ? servicio.hora_programada.slice(0, 5) : "",
      );
    } else {
      setFechaProg(new Date().toISOString().slice(0, 10));
      setHoraProg(proximoCuartoDeHora(new Date()));
    }
    setVehiculoId(servicio.vehiculo_id ?? "");
    setMaquinaId(servicio.maquina_id ?? "");
    setChoferesSeleccionados(choferes.map((c) => c.chofer_id));
    setMostrarProgramar(true);
  };

  const toggleChofer = (choferId: string) => {
    setChoferesSeleccionados((prev) =>
      prev.includes(choferId)
        ? prev.filter((cid) => cid !== choferId)
        : [...prev, choferId],
    );
  };

  const handleConfirmarProgramacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!servicio || !fechaProg) return;

    if (choferesSeleccionados.length === 0) {
      setErrorEstado("Debe seleccionar al menos un chofer para programar.");
      return;
    }

    setGuardandoProg(true);
    setErrorEstado(null);

    try {
      const { error: errRpc } = await supabase.rpc("programar_servicio", {
        p_servicio_id: servicio.id,
        p_fecha: fechaProg,
        p_hora: horaProg
          ? horaProg.length === 5
            ? `${horaProg}:00`
            : horaProg
          : null,
        p_vehiculo_id: vehiculoId || null,
        p_maquina_id: maquinaId || null,
        p_choferes: choferesSeleccionados,
      });

      if (errRpc) throw errRpc;

      setMostrarProgramar(false);
      await cargarDatos();
    } catch (err: any) {
      setErrorEstado(
        err?.message || "No se pudo programar el servicio. Probá de nuevo.",
      );
    } finally {
      setGuardandoProg(false);
    }
  };

  const ejecutarCambioEstado = async (
    nuevoEstado: EstadoServicio,
    nota?: string | null,
  ) => {
    if (!servicio) return;
    setErrorEstado(null);
    const { error } = await supabase.rpc("cambiar_estado", {
      p_servicio_id: servicio.id,
      p_nuevo: nuevoEstado,
      p_nota: nota ?? null,
    });

    if (error) {
      setErrorEstado("No se pudo cambiar el estado. Probá de nuevo.");
      return;
    }

    await cargarDatos();
  };

  const handleSeleccionarArchivos = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !servicio) return;

    const usuarioId = session?.user?.id;
    if (!usuarioId) {
      setErrorAdjuntos("Debés iniciar sesión para subir adjuntos.");
      return;
    }

    setSubiendoArchivos(true);
    setErrorAdjuntos(null);

    try {
      for (const file of Array.from(files)) {
        const nombreSaneado = file.name
          .toLowerCase()
          .replace(/\s+/g, "-")
          .replace(/[^a-z0-9._-]/g, "");
        const storagePath = `servicios/${servicio.id}/${Date.now()}-${nombreSaneado}`;

        const { error: uploadError } = await supabase.storage
          .from("adjuntos")
          .upload(storagePath, file);

        if (uploadError) throw uploadError;

        const tipo = file.name.toLowerCase().includes("remito")
          ? "remito"
          : "foto";

        const { error: insertError } = await supabase.from("adjuntos").insert({
          servicio_id: servicio.id,
          tipo,
          storage_path: storagePath,
          subido_por: usuarioId,
        });

        if (insertError) throw insertError;
      }

      const nuevosAdjuntos = await cargarAdjuntos(servicio.id);
      setAdjuntos(nuevosAdjuntos);
    } catch (err: any) {
      setErrorAdjuntos("No se pudieron subir los archivos. Probá de nuevo.");
    } finally {
      setSubiendoArchivos(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const puedeRenovar = Boolean(
    servicio &&
    servicio.tipo === "alquiler_periodo" &&
    alquiler?.fecha_hasta &&
    (servicio.estado === "en_curso" ||
      (servicio.estado === "terminado" &&
        (() => {
          const partes = alquiler.fecha_hasta.split("-").map(Number);
          if (partes.length !== 3) return false;
          const [y, m, d] = partes;
          const hastaUtc = Date.UTC(y, m - 1, d);
          const ahora = new Date();
          const hoyUtc = Date.UTC(
            ahora.getFullYear(),
            ahora.getMonth(),
            ahora.getDate(),
          );
          const diffDias = Math.round(
            (hoyUtc - hastaUtc) / (1000 * 60 * 60 * 24),
          );
          return diffDias <= 15;
        })())),
  );

  const abrirRenovar = useCallback(() => {
    if (!alquiler) return;
    const { nuevaDesde, nuevaHasta } = calcularRangoRenovacion(
      alquiler.fecha_desde,
      alquiler.fecha_hasta,
    );

    setRenvDesde(nuevaDesde);
    setRenvHasta(nuevaHasta);
    setRenvUnidad(alquiler.unidad);
    setRenvCantidad(alquiler.cantidad);
    setRenvPrecioUnidad(alquiler.precio_unidad);
    if (servicio?.moneda === "USD") {
      const c = servicio.cotizacion ? Number(servicio.cotizacion) : 1250;
      setRenvCotizacion(c);
      const montoDolares = alquiler.cantidad * alquiler.precio_unidad;
      setRenvMonto(Math.round(montoDolares * c * 100) / 100);
    } else {
      setRenvCotizacion(null);
      setRenvMonto(alquiler.cantidad * alquiler.precio_unidad);
    }
    setErrorRenovacion(null);
    setMostrarRenovar(true);
  }, [alquiler, servicio]);

  useEffect(() => {
    if (
      searchParams.get("renovar") === "1" &&
      alquiler &&
      puedeRenovar &&
      !servicioRenovado
    ) {
      abrirRenovar();
    }
  }, [searchParams, alquiler, puedeRenovar, servicioRenovado, abrirRenovar]);

  const handleCrearPresupuestoParaServicio = async () => {
    if (!servicio) return;
    try {
      setCreandoPresupuesto(true);
      setErrorPresupuesto(null);

      const { data: presCreado, error: errRpc } = await supabase.rpc(
        "crear_presupuesto_desde_servicio",
        {
          p_servicio_id: servicio.id,
        },
      );

      if (errRpc || !presCreado?.id) {
        throw new Error(errRpc?.message || "No se pudo crear el presupuesto.");
      }

      navigate(`/presupuestos/${presCreado.id}`);
    } catch (err: any) {
      setErrorPresupuesto(err.message || "Error al crear presupuesto");
      setCreandoPresupuesto(false);
    }
  };

  if (cargando) {
    return (
      <div className="py-12 text-center text-tinta-suave">
        Cargando servicio...
      </div>
    );
  }

  if (!servicio) {
    return (
      <div className="space-y-4 py-12 text-center">
        <p className="text-tinta-suave">Servicio no encontrado.</p>
        <Link to="/servicios">
          <Boton variante="secundario">Volver a servicios</Boton>
        </Link>
      </div>
    );
  }

  let fechaTexto = "—";
  if (servicio.fecha_programada) {
    fechaTexto = formatearFecha(servicio.fecha_programada);
    if (servicio.hora_programada) {
      fechaTexto += ` ${servicio.hora_programada.slice(0, 5)}`;
    }
  }

  let maquinaTexto = "—";
  if (servicio.maquinas) {
    const partes: string[] = [];
    if (servicio.maquinas.codigo_interno) {
      partes.push(servicio.maquinas.codigo_interno);
    }
    if (servicio.maquinas.tipo) {
      partes.push(
        ETIQUETA_TIPO_MAQUINA[servicio.maquinas.tipo] ?? servicio.maquinas.tipo,
      );
    }
    maquinaTexto = partes.join(" · ") || "—";
  }

  const choferesTexto =
    choferes.length > 0
      ? choferes
          .map((c) => {
            if (!c.perfiles) return null;
            return Array.isArray(c.perfiles)
              ? c.perfiles[0]?.nombre
              : c.perfiles.nombre;
          })
          .filter(Boolean)
          .join(", ") || "—"
      : "—";

  const kmTexto =
    servicio.km != null
      ? `${servicio.km} km${servicio.ida_y_vuelta ? " (ida y vuelta)" : ""}`
      : "—";

  const monto = Number(servicio.monto) || 0;
  const cobrado = Number(servicio.monto_cobrado) || 0;

  const mostrarAvisoVencimiento = Boolean(
    servicio.tipo === "alquiler_periodo" &&
    servicio.estado === "en_curso" &&
    alquiler?.fecha_hasta &&
    (() => {
      const partes = alquiler.fecha_hasta.split("-").map(Number);
      if (partes.length !== 3) return false;
      const [y, m, d] = partes;
      const hastaUtc = Date.UTC(y, m - 1, d);
      const ahora = new Date();
      const hoyUtc = Date.UTC(
        ahora.getFullYear(),
        ahora.getMonth(),
        ahora.getDate(),
      );
      const diffDias = Math.round((hastaUtc - hoyUtc) / (1000 * 60 * 60 * 24));
      return diffDias <= (alquiler.alertar_dias_antes ?? 5);
    })(),
  );

  const fechaHastaDdMm = alquiler?.fecha_hasta
    ? `${alquiler.fecha_hasta.split("-")[2]}/${alquiler.fecha_hasta.split("-")[1]}`
    : "";

  const handleCambioPrecioOCantidad = (
    cant: number,
    precio: number | null,
    cotiz = renvCotizacion,
  ) => {
    setRenvCantidad(cant);
    setRenvPrecioUnidad(precio);
    if (precio != null && cant > 0) {
      if (servicio?.moneda === "USD") {
        const c = cotiz ?? 1;
        setRenvMonto(Math.round(cant * precio * c * 100) / 100);
      } else {
        setRenvMonto(cant * precio);
      }
    }
  };

  const handleCambioFechas = (nuevaDesde: string, nuevaHasta: string) => {
    setRenvDesde(nuevaDesde);
    setRenvHasta(nuevaHasta);
    if (nuevaDesde && nuevaHasta) {
      const dias = calcularDiasAlquiler(nuevaDesde, nuevaHasta);
      const cant = calcularCantidadAlquiler(dias, renvUnidad);
      setRenvCantidad(cant);
      if (renvPrecioUnidad != null) {
        if (servicio?.moneda === "USD") {
          const c = renvCotizacion ?? 1;
          setRenvMonto(Math.round(cant * renvPrecioUnidad * c * 100) / 100);
        } else {
          setRenvMonto(cant * renvPrecioUnidad);
        }
      }
    }
  };

  const handleCambioUnidad = (u: UnidadAlquiler) => {
    setRenvUnidad(u);
    if (renvDesde && renvHasta) {
      const dias = calcularDiasAlquiler(renvDesde, renvHasta);
      const cant = calcularCantidadAlquiler(dias, u);
      setRenvCantidad(cant);
      if (renvPrecioUnidad != null) {
        if (servicio?.moneda === "USD") {
          const c = renvCotizacion ?? 1;
          setRenvMonto(Math.round(cant * renvPrecioUnidad * c * 100) / 100);
        } else {
          setRenvMonto(cant * renvPrecioUnidad);
        }
      }
    }
  };

  const handleConfirmarRenovacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!servicio || !alquiler) return;
    setGuardandoRenovacion(true);
    setErrorRenovacion(null);

    try {
      const descBase = servicio.descripcion
        ? servicio.descripcion.trim()
        : "Alquiler";
      const descripcionNueva = descBase.endsWith("(renovación)")
        ? descBase
        : `${descBase} (renovación)`;

      const esUsd = servicio.moneda === "USD";
      if (esUsd && (!renvCotizacion || renvCotizacion <= 0)) {
        throw new Error("Ingresá la cotización para el servicio en dólares.");
      }

      const montoMonedaRenovado = esUsd
        ? renvPrecioUnidad != null
          ? renvCantidad * renvPrecioUnidad
          : servicio.monto_moneda
        : null;

      const montoPesosRenovado = esUsd
        ? Math.round(
            (montoMonedaRenovado ?? 0) * (renvCotizacion ?? 1) * 100,
          ) / 100
        : renvMonto;

      // 1. Insert servicio copiando campos
      const { data: nuevoServicio, error: errServicio } = await supabase
        .from("servicios")
        .insert({
          cliente_id: servicio.cliente_id,
          tipo: "alquiler_periodo",
          estado: "consulta",
          descripcion: descripcionNueva,
          origen: servicio.origen,
          destino: servicio.destino,
          carga: servicio.carga,
          vehiculo_id: servicio.vehiculo_id,
          maquina_id: servicio.maquina_id,
          fecha_programada: renvDesde,
          hora_programada: servicio.hora_programada,
          moneda: servicio.moneda,
          monto_moneda: montoMonedaRenovado,
          cotizacion: esUsd ? renvCotizacion : null,
          monto: montoPesosRenovado,
          aplica_iva: servicio.aplica_iva,
          no_planificado: false,
          creado_por: session?.user?.id ?? null,
        })
        .select()
        .single();

      if (errServicio || !nuevoServicio) {
        throw new Error(
          errServicio?.message ?? "Error al crear el nuevo servicio",
        );
      }

      // 2. Insert alquiler con renovado_de = servicio original
      const { error: errAlquiler } = await supabase.from("alquileres").insert({
        servicio_id: nuevoServicio.id,
        fecha_desde: renvDesde,
        fecha_hasta: renvHasta,
        unidad: renvUnidad,
        cantidad: renvCantidad,
        precio_unidad: renvPrecioUnidad ?? 0,
        renovado_de: servicio.id,
        renovacion_automatica: alquiler.renovacion_automatica ?? false,
        alertar_dias_antes: alquiler.alertar_dias_antes ?? 5,
      });

      if (errAlquiler) {
        throw new Error(errAlquiler.message);
      }

      // 3. Insert servicio_choferes
      if (choferes.length > 0) {
        const { error: errChoferes } = await supabase
          .from("servicio_choferes")
          .insert(
            choferes.map((c) => ({
              servicio_id: nuevoServicio.id,
              chofer_id: c.chofer_id,
            })),
          );
        if (errChoferes) {
          throw new Error(errChoferes.message);
        }
      }

      // 4. RPC consulta → programado con nota "Renovación del #<numero original>"
      const { error: errRpc } = await supabase.rpc("cambiar_estado", {
        p_servicio_id: nuevoServicio.id,
        p_nuevo: "programado",
        p_nota: `Renovación del #${servicio.numero}`,
      });

      if (errRpc) {
        throw new Error(errRpc.message);
      }

      // 5. Navegar al nuevo servicio
      navigate(`/servicios/${nuevoServicio.id}`);
    } catch (err: any) {
      setErrorRenovacion(err.message ?? "Error al procesar la renovación");
      setGuardandoRenovacion(false);
    }
  };

  const handleReprogramarParadas = async () => {
    if (!servicio) return;
    setReprogramando(true);
    setErrorReprogramar(null);
    try {
      const { data: nuevo, error } = await supabase.rpc(
        "reprogramar_paradas_pendientes",
        {
          p_servicio_id: servicio.id,
        },
      );
      if (error) {
        throw error;
      }
      if (nuevo && (nuevo as any).id) {
        navigate(`/servicios/${(nuevo as any).id}`);
      }
    } catch (err: any) {
      console.error(
        "[PaginaServicio] Error al reprogramar paradas pendientes:",
        err,
      );
      setErrorReprogramar(
        err?.message ?? "Error al reprogramar paradas pendientes",
      );
      setReprogramando(false);
    }
  };

  let cobroPillTexto = "Pendiente de cobro";
  let cobroPillClase = "bg-alerta-suave text-alerta";
  let cobroColor = "text-alerta";

  if (cobrado === 0) {
    cobroPillTexto = "Pendiente de cobro";
    cobroPillClase = "bg-alerta-suave text-alerta";
    cobroColor = "text-alerta";
  } else if (monto > 0 && cobrado < monto) {
    cobroPillTexto = "Cobrado parcial";
    cobroPillClase = "bg-alerta-suave text-alerta";
    cobroColor = "text-alerta";
  } else {
    cobroPillTexto = "Cobrado";
    cobroPillClase = "bg-ok-suave text-ok";
    cobroColor = "text-ok";
  }

  return (
    <div className="space-y-6">
      {/* Encabezado con volver a Servicios */}
      <EncabezadoPagina
        volverA="/servicios"
        titulo={
          <div className="flex flex-wrap items-center gap-3">
            <span>Servicio #{servicio.numero}</span>
            {servicio.tipo === "traslado" && servicio.seguro_importe != null && (
              <ChipCargaAsegurada />
            )}
            {servicio.nocturno && <ChipNocturno />}
            <ChipEstado estado={servicio.estado} />
            {servicio.no_facturable && (
              <span className="rounded-full bg-fondo px-2.5 py-0.5 text-xs font-medium text-tinta-suave border border-borde">
                No se factura
              </span>
            )}
          </div>
        }
        subtitulo={
          <>
            {servicio.cliente_id ? (
              <Link
                to={`/clientes/${servicio.cliente_id}`}
                className="hover:underline text-tinta font-medium"
              >
                {servicio.clientes?.nombre ?? "—"}
              </Link>
            ) : (
              <span>{servicio.clientes?.nombre ?? "—"}</span>
            )}
            {" · "}
            {ETIQUETA_TIPO[servicio.tipo] ?? servicio.tipo}
            {servicio.presupuesto_id && (
              <>
                {" · "}
                <Link
                  to={`/presupuestos/${servicio.presupuesto_id}`}
                  className="hover:underline text-marca font-medium"
                >
                  Presupuesto #{(servicio as any).presupuestos?.numero ?? ""}
                </Link>
              </>
            )}
          </>
        }
      />

      {searchParams.get("aviso") && (
        <Aviso variante="alerta">{searchParams.get("aviso")}</Aviso>
      )}

      {searchParams.get("seguro") === "1" &&
        servicio.tipo === "traslado" &&
        servicio.seguro_importe != null && (
          <Aviso
            variante="info"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <span>
              Carga asegurada guardada. Para no olvidar el crédito fiscal del
              seguro:
            </span>
            <Link
              to={`/caja?nuevo=egreso&categoria=Seguros&comprobante=A&monto=${servicio.seguro_importe}`}
              className="font-bold underline hover:opacity-80"
            >
              Registrar la factura de la aseguradora
            </Link>
          </Aviso>
        )}

      {servicioRenovado && (
        <Aviso
          variante="info"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            Este servicio fue renovado en el{" "}
            <Link
              to={`/servicios/${servicioRenovado.id}`}
              className="font-bold underline hover:opacity-80"
            >
              #{servicioRenovado.numero}
            </Link>
          </span>
          {servicio.estado === "en_curso" && (
            <Boton
              type="button"
              variante="secundario"
              className="h-8 px-3 text-xs"
              onClick={() =>
                ejecutarCambioEstado("terminado", "Cerrado por renovación")
              }
            >
              Marcar terminado
            </Boton>
          )}
        </Aviso>
      )}

      {servicioOriginal && (
        <Aviso variante="neutro" className="flex items-center gap-2">
          <span>
            Renovación del servicio{" "}
            <Link
              to={`/servicios/${servicioOriginal.id}`}
              className="font-bold underline text-marca hover:opacity-80"
            >
              #{servicioOriginal.numero}
            </Link>
          </span>
        </Aviso>
      )}

      {servicioContinuacionDe && (
        <Aviso variante="neutro" className="flex items-center gap-2">
          <span>
            Continuación del servicio{" "}
            <Link
              to={`/servicios/${servicioContinuacionDe.id}`}
              className="font-bold underline text-marca hover:opacity-80"
            >
              #{servicioContinuacionDe.numero}
            </Link>
          </span>
        </Aviso>
      )}

      {(() => {
        if (!servicio.paradas || servicio.paradas.length === 0) return null;
        const noRealizadas = servicio.paradas.filter(
          (p) => p.estado === "no_realizada",
        );
        const completadas = servicio.paradas.filter(
          (p) => p.estado === "completada",
        );
        if (noRealizadas.length === 0) return null;

        const totalParadas = servicio.paradas.length;
        const cantCompletadas = completadas.length;

        if (servicioContinuacion) {
          return (
            <Aviso variante="info">
              <span>
                Recorrido incompleto: llegó a {cantCompletadas} de {totalParadas}{" "}
                {totalParadas === 1 ? "parada" : "paradas"}. Las paradas
                pendientes fueron reprogramadas en el{" "}
                <Link
                  to={`/servicios/${servicioContinuacion.id}`}
                  className="font-bold underline hover:opacity-80"
                >
                  #{servicioContinuacion.numero}
                </Link>
                .
              </span>
            </Aviso>
          );
        }

        const puedeReprogramar =
          (perfil?.rol === "admin" || perfil?.rol === "oficina") &&
          ["terminado", "cobrado", "facturado"].includes(servicio.estado);

        return (
          <Aviso
            variante="alerta"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <span className="font-medium">
                Recorrido incompleto: llegó a {cantCompletadas} de {totalParadas}{" "}
                {totalParadas === 1 ? "parada" : "paradas"}.
              </span>
              {errorReprogramar && (
                <p className="text-xs text-peligro mt-1">{errorReprogramar}</p>
              )}
            </div>
            {puedeReprogramar && (
              <Boton
                type="button"
                className="h-8 px-3 text-xs"
                onClick={handleReprogramarParadas}
                disabled={reprogramando}
              >
                {reprogramando
                  ? "Reprogramando…"
                  : "Reprogramar paradas pendientes"}
              </Boton>
            )}
          </Aviso>
        );
      })()}

      {servicio.no_planificado && (
        <Aviso variante="alerta">
          Cargado por el chofer en la calle. Completá cliente y monto.
        </Aviso>
      )}

      {mostrarAvisoVencimiento && (
        <Aviso
          variante="alerta"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <span>Este alquiler vence el {fechaHastaDdMm}. ¿Renovar?</span>
          {puedeRenovar && !servicioRenovado && (
            <Boton
              type="button"
              className="h-8 px-3 text-xs"
              onClick={abrirRenovar}
            >
              Renovar alquiler
            </Boton>
          )}
        </Aviso>
      )}

      {/* Formulario inline Renovar alquiler */}
      {mostrarRenovar && (
        <Tarjeta className="p-5 space-y-4 border-marca">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-tinta">
                Renovar alquiler
              </h2>
              <p className="text-xs text-tinta-suave">
                Crea un nuevo servicio encadenado a partir del #
                {servicio.numero}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMostrarRenovar(false)}
              className="text-xs text-tinta-suave hover:text-tinta"
            >
              Cerrar
            </button>
          </div>

          {errorRenovacion && (
            <Aviso variante="peligro">{errorRenovacion}</Aviso>
          )}

          <form onSubmit={handleConfirmarRenovacion} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <Etiqueta htmlFor="renv_desde">Desde</Etiqueta>
                <Entrada
                  id="renv_desde"
                  type="date"
                  required
                  value={renvDesde}
                  onChange={(e) =>
                    handleCambioFechas(e.target.value, renvHasta)
                  }
                />
              </div>

              <div>
                <Etiqueta htmlFor="renv_hasta">Hasta</Etiqueta>
                <Entrada
                  id="renv_hasta"
                  type="date"
                  required
                  value={renvHasta}
                  onChange={(e) =>
                    handleCambioFechas(renvDesde, e.target.value)
                  }
                />
              </div>

              <div>
                <Etiqueta htmlFor="renv_unidad">Unidad</Etiqueta>
                <Selector
                  id="renv_unidad"
                  value={renvUnidad}
                  onChange={(e) =>
                    handleCambioUnidad(e.target.value as UnidadAlquiler)
                  }
                >
                  <option value="dia">Día</option>
                  <option value="semana">Semana</option>
                  <option value="quincena">Quincena</option>
                  <option value="mes">Mes</option>
                </Selector>
              </div>

              <div>
                <Etiqueta htmlFor="renv_cantidad">Cantidad</Etiqueta>
                <Entrada
                  id="renv_cantidad"
                  type="number"
                  min="1"
                  required
                  value={renvCantidad}
                  onChange={(e) =>
                    handleCambioPrecioOCantidad(
                      Math.max(1, Number(e.target.value)),
                      renvPrecioUnidad,
                    )
                  }
                />
              </div>
            </div>

            {servicio.moneda === "USD" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Etiqueta htmlFor="renv_precio_unidad">
                      Precio por unidad (U$S) *
                    </Etiqueta>
                    <EntradaMonto
                      id="renv_precio_unidad"
                      required
                      valor={renvPrecioUnidad}
                      onChange={(v) =>
                        handleCambioPrecioOCantidad(
                          renvCantidad,
                          v,
                          renvCotizacion,
                        )
                      }
                    />
                    <p className="mt-1 text-xs text-tinta-suave">
                      Precio en dólares pactado
                    </p>
                  </div>

                  <div>
                    <Etiqueta htmlFor="renv_cotizacion">
                      Nueva cotización *
                    </Etiqueta>
                    <Entrada
                      id="renv_cotizacion"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={renvCotizacion ?? ""}
                      onChange={(e) => {
                        const val =
                          e.target.value === "" ? null : Number(e.target.value);
                        setRenvCotizacion(val);
                        if (renvPrecioUnidad != null && val != null && val > 0) {
                          setRenvMonto(
                            Math.round(
                              renvCantidad * renvPrecioUnidad * val * 100,
                            ) / 100,
                          );
                        }
                      }}
                      placeholder="Ej: 1300"
                    />
                    <p className="mt-1 text-xs text-tinta-suave">
                      Cotización para este período
                    </p>
                  </div>
                </div>

                <div className="rounded-md border border-borde bg-fondo p-3 text-xs text-tinta-suave flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Monto en U$S:{" "}
                    <strong className="text-tinta text-sm font-semibold">
                      U$S{" "}
                      {renvPrecioUnidad != null
                        ? (renvCantidad * renvPrecioUnidad).toLocaleString(
                            "es-AR",
                          )
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Equivalente en pesos:{" "}
                    <strong className="text-tinta text-sm font-semibold">
                      {formatearPesos(renvMonto)}
                    </strong>
                    {renvCotizacion && (
                      <span className="ml-1 text-tinta-suave font-normal">
                        (a ${renvCotizacion.toLocaleString("es-AR")})
                      </span>
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Etiqueta htmlFor="renv_precio_unidad">
                    Precio por unidad
                  </Etiqueta>
                  <EntradaMonto
                    id="renv_precio_unidad"
                    required
                    valor={renvPrecioUnidad}
                    onChange={(v) =>
                      handleCambioPrecioOCantidad(renvCantidad, v)
                    }
                  />
                  <p className="mt-1 text-xs text-tinta-suave">
                    Mismo precio original o actualizado
                  </p>
                </div>

                <div>
                  <Etiqueta htmlFor="renv_monto">Monto recalculado</Etiqueta>
                  <EntradaMonto
                    id="renv_monto"
                    required
                    valor={renvMonto}
                    onChange={setRenvMonto}
                  />
                  <p className="mt-1 text-xs text-tinta-suave">
                    {renvCantidad}{" "}
                    {formatearUnidadPlural(renvUnidad, renvCantidad)} ×{" "}
                    {formatearPesos(renvPrecioUnidad)}
                  </p>
                </div>
              </div>
            )}

            {/* Datos informativos heredados */}
            <div className="rounded-md border border-borde bg-fondo p-3 text-xs text-tinta-suave space-y-1">
              <div>
                <strong className="text-tinta">Cliente:</strong>{" "}
                {servicio.clientes?.nombre ?? "—"}
              </div>
              <div>
                <strong className="text-tinta">Máquina:</strong>{" "}
                {servicio.maquinas?.codigo_interno
                  ? `${servicio.maquinas.codigo_interno} (${servicio.maquinas.tipo})`
                  : "—"}
              </div>
              {servicio.vehiculos?.nombre && (
                <div>
                  <strong className="text-tinta">Vehículo:</strong>{" "}
                  {servicio.vehiculos.nombre}
                </div>
              )}
              {choferes.length > 0 && (
                <div>
                  <strong className="text-tinta">Choferes:</strong>{" "}
                  {choferes
                    .map((c) => (c.perfiles as any)?.nombre)
                    .filter(Boolean)
                    .join(", ") || "—"}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Boton
                type="button"
                variante="secundario"
                onClick={() => setMostrarRenovar(false)}
                disabled={guardandoRenovacion}
              >
                Cancelar
              </Boton>
              <Boton
                type="submit"
                disabled={
                  guardandoRenovacion ||
                  !renvDesde ||
                  !renvHasta ||
                  renvMonto == null
                }
              >
                {guardandoRenovacion
                  ? "Creando renovación…"
                  : "Confirmar renovación"}
              </Boton>
            </div>
          </form>
        </Tarjeta>
      )}

      {/* Formulario inline Registrar cobro */}
      {mostrarCobro && (
        <FormularioCobro
          clienteId={servicio.cliente_id}
          origen="servicio"
          servicios={[
            {
              id: servicio.id,
              numero: servicio.numero,
              descripcion: servicio.descripcion,
              fecha_programada: servicio.fecha_programada,
              monto: servicio.monto,
              monto_cobrado: servicio.monto_cobrado,
            },
          ]}
          fechaDefault={
            servicio.fecha_programada ??
            (servicio.fecha_inicio
              ? servicio.fecha_inicio.slice(0, 10)
              : undefined)
          }
          onGuardado={() => {
            setMostrarCobro(false);
            cargarDatos();
          }}
          onCancelar={() => setMostrarCobro(false)}
        />
      )}

      {/* Formulario inline Programar */}
      {mostrarProgramar && (
        <Tarjeta className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-tinta">
              Programar servicio
            </h2>
            <button
              type="button"
              onClick={() => setMostrarProgramar(false)}
              className="text-xs text-tinta-suave hover:text-tinta"
            >
              Cerrar
            </button>
          </div>
          <form
            onSubmit={handleConfirmarProgramacion}
            className="space-y-4 pb-[72px] md:pb-0"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Etiqueta htmlFor="fecha_prog">Fecha</Etiqueta>
                <Entrada
                  id="fecha_prog"
                  type="date"
                  required
                  value={fechaProg}
                  onChange={(e) => setFechaProg(e.target.value)}
                />
              </div>
              <div>
                <Etiqueta htmlFor="hora_prog">Hora</Etiqueta>
                <Entrada
                  id="hora_prog"
                  type="time"
                  value={horaProg}
                  onChange={(e) => setHoraProg(e.target.value)}
                />
              </div>
              <div>
                <Etiqueta htmlFor="vehiculo_prog">Vehículo</Etiqueta>
                <Selector
                  id="vehiculo_prog"
                  value={vehiculoId}
                  onChange={(e) => setVehiculoId(e.target.value)}
                >
                  <option value="">Sin vehículo</option>
                  {listaVehiculos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nombre}
                    </option>
                  ))}
                </Selector>
              </div>
              <div>
                <Etiqueta htmlFor="maquina_prog">Máquina</Etiqueta>
                <Selector
                  id="maquina_prog"
                  value={maquinaId}
                  onChange={(e) => setMaquinaId(e.target.value)}
                >
                  <option value="">Sin máquina</option>
                  {listaMaquinas.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.codigo_interno ? `${m.codigo_interno} · ` : ""}
                      {ETIQUETA_TIPO_MAQUINA[m.tipo] ?? m.tipo}
                    </option>
                  ))}
                </Selector>
              </div>
            </div>

            <div>
              <Etiqueta>Choferes</Etiqueta>
              {listaChoferes.length === 0 ? (
                <p className="text-xs text-tinta-suave">
                  No hay choferes disponibles.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {listaChoferes.map((ch) => {
                    const seleccionado = choferesSeleccionados.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChofer(ch.id)}
                        aria-pressed={seleccionado}
                        className={`h-10 px-3 rounded-md border text-sm font-medium transition-colors text-center ${
                          seleccionado
                            ? "border-marca bg-marca-suave text-marca"
                            : "border-borde bg-superficie text-tinta-suave hover:bg-fondo"
                        }`}
                      >
                        {ch.nombre}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <BarraAcciones>
              <Boton
                type="button"
                variante="secundario"
                onClick={() => setMostrarProgramar(false)}
                disabled={guardandoProg}
              >
                Cancelar
              </Boton>
              <Boton type="submit" disabled={guardandoProg}>
                {guardandoProg ? "Guardando..." : "Confirmar programación"}
              </Boton>
            </BarraAcciones>
          </form>
        </Tarjeta>
      )}

      {/* Dos columnas */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
        {/* Columna izquierda: Datos y Notas */}
        <div className="space-y-6">
          <Tarjeta className="p-5 space-y-4">
            {/* Encabezado con 'Datos del servicio' y 'Registrado el...' */}
            <div className="flex items-center justify-between pb-3 border-b border-borde">
              <h2 className="text-base font-semibold text-tinta">
                Datos del servicio
              </h2>
              <span className="text-xs text-tinta-suave">
                Registrado el {formatearFecha(servicio.created_at)}
              </span>
            </div>

            {/* Grilla de datos */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              {/* Recorrido ocupando 2 columnas */}
              <div className="md:col-span-2">
                <span className="text-xs font-medium text-tinta-suave block mb-1">
                  Recorrido
                </span>
                {servicio.paradas && servicio.paradas.length > 0 ? (
                  <div className="space-y-2 rounded-lg border border-borde bg-fondo p-3">
                    {/* Origen */}
                    <div className="flex items-start gap-2.5">
                      <span className="inline-flex h-5 items-center justify-center rounded-full bg-superficie px-2 text-[11px] font-semibold text-tinta border border-borde shrink-0 mt-0.5">
                        Origen
                      </span>
                      <span className="font-medium text-tinta text-sm">
                        {servicio.origen || "—"}
                      </span>
                    </div>

                    {/* Paradas */}
                    <div className="space-y-2 pl-2 border-l-2 border-borde ml-3 pt-1">
                      {servicio.paradas.map((p) => (
                        <div
                          key={p.id ?? p.orden}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded bg-superficie p-2 border border-borde"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-marca-suave text-marca text-xs font-bold shrink-0">
                                {p.orden}
                              </span>
                              <span className="font-medium text-tinta text-sm">
                                {p.direccion}
                              </span>
                              {p.localidad && (
                                <span className="text-xs text-tinta-suave">
                                  ({p.localidad})
                                </span>
                              )}
                            </div>
                            {(p.carga ||
                              p.carga_desde === "parada_anterior" ||
                              p.notas) && (
                              <div className="text-xs text-tinta-suave pl-7 mt-0.5 space-x-2">
                                {p.carga && (
                                  <span>
                                    <strong className="text-tinta">Deja:</strong>{" "}
                                    {p.carga}
                                  </span>
                                )}
                                <span>
                                  (se carga en:{" "}
                                  {p.carga_desde === "origen"
                                    ? "Origen"
                                    : "Parada anterior"}
                                  )
                                </span>
                                {p.notas && (
                                  <span className="italic">· {p.notas}</span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="shrink-0 self-end sm:self-center pl-7 sm:pl-0">
                            <ChipEstadoParada estado={p.estado} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-tinta">
                    {servicio.origen && servicio.destino ? (
                      <>
                        <span className="font-medium">{servicio.origen}</span>
                        <ArrowRight className="size-4 text-tinta-suave shrink-0" />
                        <span className="font-medium">{servicio.destino}</span>
                      </>
                    ) : servicio.origen ? (
                      <span className="font-medium">{servicio.origen}</span>
                    ) : servicio.destino ? (
                      <span className="font-medium">{servicio.destino}</span>
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Fecha programada
                </span>
                <div className="text-tinta font-medium mt-0.5">
                  {fechaTexto}
                </div>
              </div>

              {servicio.fecha_inicio &&
                servicio.fecha_fin &&
                new Date(servicio.fecha_inicio).getTime() !==
                  new Date(servicio.fecha_fin).getTime() && (
                  <div>
                    <span className="text-xs font-medium text-tinta-suave block">
                      Duración
                    </span>
                    <div className="text-tinta font-medium mt-0.5">
                      {formatearDuracion(
                        servicio.fecha_inicio,
                        servicio.fecha_fin,
                      )}
                    </div>
                  </div>
                )}

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Carga
                </span>
                <div className="text-tinta font-medium mt-0.5">
                  {servicio.carga || "—"}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Km
                </span>
                <div className="text-tinta font-medium mt-0.5">{kmTexto}</div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Vehículo
                </span>
                <div className="text-tinta font-medium mt-0.5">
                  {servicio.vehiculos?.nombre || "—"}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Máquina
                </span>
                <div className="text-tinta font-medium mt-0.5">
                  {maquinaTexto}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Choferes
                </span>
                <div className="text-tinta font-medium mt-0.5">
                  {choferesTexto}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Remito
                </span>
                <div className="text-tinta font-medium mt-0.5 tabular-nums">
                  {servicio.remito || "—"}
                </div>
              </div>

              <div>
                <span className="text-xs font-medium text-tinta-suave block">
                  Orden de compra
                </span>
                <div className="text-tinta font-medium mt-0.5 tabular-nums">
                  {servicio.orden_compra || "—"}
                </div>
              </div>

              {servicio.factura_id && (
                <div>
                  <span className="text-xs font-medium text-tinta-suave block">
                    Factura
                  </span>
                  <div className="text-tinta font-medium mt-0.5">
                    <Link
                      to="/facturacion?tab=facturas"
                      className="text-marca hover:underline"
                    >
                      Factura:{" "}
                      {servicio.facturas
                        ? `${formatearNumeroFactura(
                            servicio.facturas.tipo,
                            servicio.facturas.punto_venta,
                            servicio.facturas.numero,
                          )} · ${formatearFecha(servicio.facturas.fecha)}`
                        : "Ver en facturación"}
                    </Link>
                  </div>
                </div>
              )}

              {servicio.tipo === "alquiler_periodo" && alquiler && (
                <>
                  <div>
                    <span className="text-xs font-medium text-tinta-suave block">
                      Período
                    </span>
                    <div className="text-tinta font-medium mt-0.5">
                      {formatearFecha(alquiler.fecha_desde)} →{" "}
                      {formatearFecha(alquiler.fecha_hasta)}
                    </div>
                  </div>

                  <div>
                    <span className="text-xs font-medium text-tinta-suave block">
                      Unidad y cantidad
                    </span>
                    <div className="text-tinta font-medium mt-0.5">
                      {alquiler.cantidad}{" "}
                      {formatearUnidadPlural(
                        alquiler.unidad,
                        alquiler.cantidad,
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-xs font-medium text-tinta-suave block">
                      Precio por unidad
                    </span>
                    <div className="text-tinta font-medium mt-0.5 tabular-nums">
                      {servicio.moneda === "USD"
                        ? `U$S ${(alquiler.precio_unidad ?? 0).toLocaleString("es-AR")}`
                        : formatearPesos(alquiler.precio_unidad)}
                    </div>
                  </div>

                  <div>
                    <span className="text-xs font-medium text-tinta-suave block">
                      Renovación automática
                    </span>
                    <div className="text-tinta font-medium mt-0.5">
                      {alquiler.renovacion_automatica ? "Sí" : "No"}
                    </div>
                  </div>
                </>
              )}

              <div className="md:col-span-2">
                <span className="text-xs font-medium text-tinta-suave block">
                  Descripción
                </span>
                <div className="text-tinta whitespace-pre-wrap mt-0.5">
                  {servicio.descripcion || "—"}
                </div>
              </div>

              {servicio.desglose && servicio.desglose.length > 0 && (
                <div className="md:col-span-2">
                  <span className="text-xs font-medium text-tinta-suave block">
                    Desglose
                  </span>
                  <ul className="text-tinta mt-0.5 list-disc pl-5 space-y-0.5">
                    {servicio.desglose.map((linea, i) => (
                      <li key={i}>{linea}</li>
                    ))}
                  </ul>
                </div>
              )}

              {servicio.carga_asegurada_usd != null && Number(servicio.carga_asegurada_usd) > 0 && (
                <div className="md:col-span-2">
                  <span className="text-xs font-medium text-tinta-suave block">
                    Valor de la carga asegurada
                  </span>
                  <div className="text-tinta font-medium mt-0.5">
                    {formatearDolares(Number(servicio.carga_asegurada_usd))}
                  </div>
                </div>
              )}

              {/* Monto y Cobrado van últimos con pt-3 border-t border-borde */}
              <div className="pt-3 border-t border-borde">
                <span className="text-xs font-medium text-tinta-suave block">
                  Monto
                </span>
                <div className="text-base font-semibold text-tinta tabular-nums mt-0.5">
                  {servicio.moneda === "USD" ? (
                    <div>
                      <div>{formatearDolares(servicio.monto_moneda)}</div>
                      <div className="text-xs text-tinta-suave font-normal">
                        {formatearPesos(servicio.monto)} a {formatearPesos(servicio.cotizacion)}
                      </div>
                    </div>
                  ) : (
                    formatearPesos(servicio.monto)
                  )}
                  {servicio.tipo === "traslado" && servicio.seguro_importe != null && (
                    <div className="text-xs text-tinta-suave font-normal mt-0.5">
                      incluye seguro $ {formatearMontoEntrada(servicio.seguro_importe)}
                    </div>
                  )}
                </div>
                {servicio.tipo === "traslado" &&
                  servicio.seguro_importe != null &&
                  perfil?.rol !== "chofer" && (
                    <div className="mt-2">
                      <Link
                        to={`/caja?nuevo=egreso&categoria=Seguros&comprobante=A&monto=${servicio.seguro_importe}`}
                        className="text-xs font-medium text-marca hover:underline"
                      >
                        Registrar la factura de la aseguradora
                      </Link>
                    </div>
                  )}
              </div>

              <div className="pt-3 border-t border-borde">
                <span className="text-xs font-medium text-tinta-suave block">
                  Cobrado
                </span>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <span
                    className={`text-base font-semibold tabular-nums ${cobroColor}`}
                  >
                    {formatearPesos(servicio.monto_cobrado)}
                  </span>
                  <span
                    className={`inline-flex items-center text-[12px] font-medium rounded-full px-2 py-px ${cobroPillClase}`}
                  >
                    {cobroPillTexto}
                  </span>
                </div>
                {cobrosAplicados.length > 0 && (
                  <div className="mt-2.5 space-y-1">
                    {cobrosAplicados.map((ca, idx) => {
                      const c = ca.cobros;
                      if (!c) return null;
                      const fechaObj = new Date(
                        c.fecha.length === 10 ? `${c.fecha}T00:00:00` : c.fecha,
                      );
                      const diaMes = `${String(fechaObj.getDate()).padStart(2, "0")}/${String(fechaObj.getMonth() + 1).padStart(2, "0")}`;
                      const medioTexto =
                        ETIQUETA_MEDIO_PAGO[c.medio] ?? c.medio;

                      return (
                        <div key={idx} className="text-xs text-tinta-suave">
                          {diaMes} · {medioTexto} · {formatearPesos(ca.monto)}
                          {c.estado === "pendiente" && (
                            <span className="text-alerta"> · pendiente</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Sección Adjuntos (N) */}
            <div className="pt-5 border-t border-borde">
              <h3 className="text-sm font-semibold text-tinta mb-3">
                Adjuntos ({adjuntos.length})
              </h3>
              <div className="flex flex-wrap items-start gap-4">
                {adjuntos.map((adj) => (
                  <a
                    key={adj.id}
                    href={adj.urlFirmada}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex flex-col items-center gap-1.5 focus:outline-none"
                    title={adj.nombreArchivo}
                  >
                    <div className="w-24 h-24 rounded-md border border-borde bg-fondo flex items-center justify-center overflow-hidden transition-colors group-hover:border-marca">
                      {adj.esImagen && adj.urlFirmada ? (
                        <img
                          src={adj.urlFirmada}
                          alt={adj.nombreArchivo}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <FileText className="size-8 text-tinta-suave group-hover:text-marca transition-colors" />
                      )}
                    </div>
                    <span
                      className="w-24 truncate text-center text-xs text-tinta"
                      title={adj.nombreArchivo}
                    >
                      {adj.nombreArchivo}
                    </span>
                  </a>
                ))}

                {/* Botón Agregar */}
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    disabled={subiendoArchivos}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-24 h-24 rounded-md border-2 border-dashed border-borde hover:border-marca hover:bg-fondo flex flex-col items-center justify-center gap-1 text-tinta-suave hover:text-marca transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {subiendoArchivos ? (
                      <span className="text-xs font-medium">Subiendo…</span>
                    ) : (
                      <>
                        <Plus className="size-5" />
                        <span className="text-xs font-medium">Agregar</span>
                      </>
                    )}
                  </button>
                  <span className="w-24 truncate text-center text-xs text-transparent select-none">
                    &nbsp;
                  </span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  multiple
                  className="hidden"
                  onChange={handleSeleccionarArchivos}
                />
              </div>
              {errorAdjuntos && (
                <Aviso variante="peligro" className="mt-3">
                  {errorAdjuntos}
                </Aviso>
              )}
            </div>

            {/* Barra de acciones dentro de la tarjeta Datos con pt-6 mt-6 border-t border-borde */}
            <div className="pt-6 mt-6 border-t border-borde space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {puedeRenovar && !servicioRenovado && (
                  <Boton onClick={abrirRenovar}>Renovar alquiler</Boton>
                )}

                {servicio.estado === "consulta" && (
                  <Boton
                    onClick={() =>
                      ejecutarCambioEstado("presupuestado", "Presupuestado")
                    }
                  >
                    Marcar presupuestado
                  </Boton>
                )}

                {servicio.estado === "presupuestado" && (
                  <Boton
                    onClick={() =>
                      ejecutarCambioEstado(
                        "aceptado",
                        "Aceptado por el cliente",
                      )
                    }
                  >
                    Aceptado por el cliente
                  </Boton>
                )}

                {servicio.estado === "aceptado" && (
                  <Boton onClick={abrirProgramar}>Programar</Boton>
                )}

                {servicio.estado === "programado" && (
                  <>
                    <Boton
                      onClick={() =>
                        ejecutarCambioEstado("en_curso", "Iniciado")
                      }
                    >
                      Iniciar
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => setMostrarCobro(true)}
                    >
                      Registrar cobro
                    </Boton>
                    <Boton variante="secundario" onClick={abrirProgramar}>
                      Programar de nuevo
                    </Boton>
                  </>
                )}

                {servicio.estado === "en_curso" && (
                  <>
                    <Boton
                      onClick={() =>
                        ejecutarCambioEstado("terminado", "Terminado")
                      }
                    >
                      Terminé
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => setMostrarCobro(true)}
                    >
                      Registrar cobro
                    </Boton>
                  </>
                )}

                {servicio.estado === "terminado" && (
                  <>
                    <Boton onClick={() => setMostrarCobro(true)}>
                      Registrar cobro
                    </Boton>
                    {!servicio.factura_id && !servicio.no_facturable && (
                      <Link to="/facturacion">
                        <Boton variante="secundario">Facturar</Boton>
                      </Link>
                    )}
                  </>
                )}

                {servicio.estado === "cobrado" && (
                  <>
                    <Boton
                      variante="secundario"
                      onClick={() => setMostrarCobro(true)}
                    >
                      Registrar cobro
                    </Boton>
                    {!servicio.factura_id && !servicio.no_facturable && (
                      <Link to="/facturacion">
                        <Boton variante="secundario">Facturar</Boton>
                      </Link>
                    )}
                  </>
                )}

                {servicio.no_facturable && (
                  <Boton
                    variante="secundario"
                    onClick={async () => {
                      const { error } = await supabase
                        .from("servicios")
                        .update({ no_facturable: false })
                        .eq("id", servicio.id);
                      if (!error) {
                        await cargarDatos();
                      }
                    }}
                  >
                    Volver a facturable
                  </Boton>
                )}

                {servicio.estado !== "cancelado" &&
                  servicio.estado !== "facturado" && (
                    <Boton
                      variante="peligro"
                      onClick={async () => {
                        if (
                          window.confirm(
                            `¿Seguro que querés cancelar el servicio #${servicio.numero}?`,
                          )
                        ) {
                          await ejecutarCambioEstado(
                            "cancelado",
                            "Cancelado desde oficina",
                          );
                        }
                      }}
                    >
                      Cancelar
                    </Boton>
                  )}
              </div>

              {errorEstado && <Aviso variante="peligro">{errorEstado}</Aviso>}
            </div>
          </Tarjeta>

          {/* Presupuesto asociado o botón para crear presupuesto */}
          {servicio.presupuesto_id ? (
            <Tarjeta className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-tinta">Presupuesto</h2>
                  <p className="text-sm text-tinta-suave">
                    Este servicio forma parte del Presupuesto #{(servicio as any).presupuestos?.numero ?? ""}
                  </p>
                </div>
                <Link to={`/presupuestos/${servicio.presupuesto_id}`}>
                  <Boton variante="secundario" className="text-xs">
                    Ver presupuesto
                  </Boton>
                </Link>
              </div>
            </Tarjeta>
          ) : ["consulta", "presupuestado", "aceptado"].includes(servicio.estado) ? (
            <Tarjeta className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-tinta">Presupuesto</h2>
                  <p className="text-sm text-tinta-suave">
                    Este servicio no está asociado a ningún presupuesto formal.
                  </p>
                </div>
                <Boton
                  variante="primario"
                  className="text-xs"
                  disabled={creandoPresupuesto || (!servicio.monto && servicio.tipo !== "alquiler_periodo")}
                  onClick={handleCrearPresupuestoParaServicio}
                >
                  Crear presupuesto para este servicio
                </Boton>
              </div>
              {!servicio.monto && servicio.tipo !== "alquiler_periodo" && (
                <Aviso variante="alerta">
                  Cargá el monto para generar el presupuesto.
                </Aviso>
              )}
              {errorPresupuesto && <Aviso variante="peligro">{errorPresupuesto}</Aviso>}
            </Tarjeta>
          ) : null}

          {/* Tarjeta Notas si tiene contenido */}
          {servicio.notas?.trim() && (
            <Tarjeta className="p-5 space-y-3">
              <h2 className="text-sm font-medium text-tinta">Notas</h2>
              <div className="text-sm text-tinta-suave bg-fondo rounded-md border border-borde p-3 whitespace-pre-wrap">
                {servicio.notas}
              </div>
            </Tarjeta>
          )}
        </div>

        {/* Columna derecha: Tarjeta Historial */}
        <Tarjeta className="p-5 space-y-4">
          <h2 className="text-lg font-semibold text-tinta">Historial</h2>
          <LineaTiempo eventos={eventos} />
        </Tarjeta>
      </div>
    </div>
  );
}
