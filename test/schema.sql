CREATE SEQUENCE IF NOT EXISTS actividades_id_seq;
CREATE SEQUENCE IF NOT EXISTS asistencia_id_seq;
CREATE SEQUENCE IF NOT EXISTS asistencia_cliente_id_asistencia_seq;
CREATE SEQUENCE IF NOT EXISTS categorias_ejercicio_id_categoria_seq;
CREATE SEQUENCE IF NOT EXISTS clientes_id_seq;
CREATE SEQUENCE IF NOT EXISTS contrato_condiciones_id_condicion_seq;
CREATE SEQUENCE IF NOT EXISTS contratos_profesor_id_contrato_seq;
CREATE SEQUENCE IF NOT EXISTS cronograma_id_seq;
CREATE SEQUENCE IF NOT EXISTS disciplinas_id_seq;
CREATE SEQUENCE IF NOT EXISTS disciplinas_imagenes_id_seq;
CREATE SEQUENCE IF NOT EXISTS ejercicios_id_seq;
CREATE SEQUENCE IF NOT EXISTS ficha_medica_id_ficha_seq;
CREATE SEQUENCE IF NOT EXISTS horarios_id_seq;
CREATE SEQUENCE IF NOT EXISTS huellas_cliente_id_huella_seq;
CREATE SEQUENCE IF NOT EXISTS inscripcion_id_seq;
CREATE SEQUENCE IF NOT EXISTS lista_espera_id_espera_seq;
CREATE SEQUENCE IF NOT EXISTS matricula_precio_id_matricula_precio_seq;
CREATE SEQUENCE IF NOT EXISTS matriculas_id_matricula_seq;
CREATE SEQUENCE IF NOT EXISTS permisos_id_permiso_seq;
CREATE SEQUENCE IF NOT EXISTS planes_nutricion_id_plan_seq;
CREATE SEQUENCE IF NOT EXISTS precios_id_seq;
CREATE SEQUENCE IF NOT EXISTS profesores_id_seq;
CREATE SEQUENCE IF NOT EXISTS progreso_id_seq;
CREATE SEQUENCE IF NOT EXISTS reserva_muscu_id_seq;
CREATE SEQUENCE IF NOT EXISTS revisaciones_medicas_id_revision_seq;
CREATE SEQUENCE IF NOT EXISTS revision_precio_id_precio_revision_seq;
CREATE SEQUENCE IF NOT EXISTS roles_id_rol_seq;
CREATE SEQUENCE IF NOT EXISTS rutinas_id_seq;
CREATE SEQUENCE IF NOT EXISTS servicios_id_seq;
CREATE SEQUENCE IF NOT EXISTS sueldos_pagados_id_sueldo_seq;
CREATE SEQUENCE IF NOT EXISTS suscripciones_id_seq;
CREATE SEQUENCE IF NOT EXISTS usuarios_id_seq;

-- Esquema local de prueba (generado desde information_schema; sin datos)
CREATE TABLE "actividades" (
  "id_actividad" int8 DEFAULT nextval('actividades_id_seq'::regclass) NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "nombre_a" varchar(255) NOT NULL,
  "max_inasistencia" int8 NOT NULL,
  "descripcion_a" varchar(500),
  "id_precio" int8,
  "activo_a" bool DEFAULT true NOT NULL,
  "tipo_a" varchar(20) DEFAULT 'fijo'::character varying NOT NULL
);

CREATE TABLE "asistencia" (
  "id_asistencia" int8 DEFAULT nextval('asistencia_id_seq'::regclass) NOT NULL,
  "id_profesor" int8 NOT NULL,
  "hora_fecha_entrada" timestamp NOT NULL,
  "hora_fecha_salida" timestamp NOT NULL
);

CREATE TABLE "asistencia_cliente" (
  "id_asistencia" int8 DEFAULT nextval('asistencia_cliente_id_asistencia_seq'::regclass) NOT NULL,
  "id_cliente" int8,
  "dni_ingresado" int8 NOT NULL,
  "id_suscripcion" int8,
  "fecha_hora" timestamp DEFAULT now() NOT NULL,
  "permitido" bool NOT NULL,
  "motivo" varchar(30) NOT NULL,
  "mensaje" text,
  "metodo" varchar(10) DEFAULT 'huella'::character varying NOT NULL
);

CREATE TABLE "asistencia_profesor" (
  "id_horario" int8 NOT NULL,
  "id_profesor" int8 NOT NULL,
  "fecha" date NOT NULL,
  "asistio" bool DEFAULT false NOT NULL,
  "observacion" text,
  "actualizado_en" timestamp DEFAULT now()
);

CREATE TABLE "bkp_horarios_prof" (
  "id_horario" int8,
  "id_profesor" int8
);

CREATE TABLE "categorias_ejercicio" (
  "id_categoria" int8 DEFAULT nextval('categorias_ejercicio_id_categoria_seq'::regclass) NOT NULL,
  "nombre_categoria" varchar(50) NOT NULL,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "categorias_movimiento" (
  "id_categoria" int8 NOT NULL,
  "nombre_cm" varchar(60) NOT NULL,
  "tipo_cm" varchar(10) NOT NULL,
  "activo_cm" bool DEFAULT true NOT NULL
);

CREATE TABLE "clientes" (
  "id_cliente" int8 DEFAULT nextval('clientes_id_seq'::regclass) NOT NULL,
  "id_usuario" int8 NOT NULL,
  "nomap_c" varchar(255) NOT NULL,
  "venc_ficha_medica" date,
  "activo_c" bool NOT NULL,
  "direccion_c" varchar(255),
  "telefono_c" varchar(20),
  "tel_emergencia_c" varchar(20),
  "fecha_nac_c" date,
  "fecha_entrega_ficha_medica" date,
  "fecha_baja" date,
  "tipo_baja" varchar(20),
  "motivo_baja" text,
  "pin_acceso_c" varchar(10),
  "tutor_nombre_c" varchar(255),
  "tutor_dni_c" int4,
  "tutor_parentesco_c" varchar(50),
  "origen_c" varchar(30),
  "llave_acceso_c" varchar(50)
);

CREATE TABLE "contrato_condiciones" (
  "id_condicion" int8 DEFAULT nextval('contrato_condiciones_id_condicion_seq'::regclass) NOT NULL,
  "id_contrato" int8 NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "modalidad" varchar(20) NOT NULL,
  "valor" numeric(12,2) NOT NULL
);

CREATE TABLE "contratos_profesor" (
  "id_contrato" int8 DEFAULT nextval('contratos_profesor_id_contrato_seq'::regclass) NOT NULL,
  "id_profesor" int8 NOT NULL,
  "fecha_alta" date DEFAULT CURRENT_DATE NOT NULL,
  "duracion_meses" int4,
  "fecha_vencimiento" date,
  "estado" varchar(20) DEFAULT 'vigente'::character varying NOT NULL,
  "fecha_baja" date,
  "tipo_baja" varchar(20),
  "motivo_baja" text,
  "id_usuario_alta" int8,
  "id_usuario_baja" int8,
  "observaciones" text,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "cronograma" (
  "id_cronograma" int8 DEFAULT nextval('cronograma_id_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "id_profesor" int8 NOT NULL,
  "id_rutina" int8 NOT NULL,
  "mes_c" varchar(255) NOT NULL,
  "semana_c" int4 DEFAULT 1 NOT NULL
);

CREATE TABLE "disciplinas" (
  "id_disciplina" int8 DEFAULT nextval('disciplinas_id_seq'::regclass) NOT NULL,
  "nombre_d" varchar(255) NOT NULL,
  "descripcion_d" varchar(255) NOT NULL,
  "id_precio" int8 NOT NULL,
  "activo_d" bool DEFAULT true NOT NULL,
  "imagen_d" varchar(255),
  "tipo_d" varchar(20) DEFAULT 'horario_fijo'::character varying NOT NULL,
  "requiere_matricula" bool DEFAULT false NOT NULL,
  "requiere_revision" bool DEFAULT false NOT NULL,
  "usa_lista_espera" bool DEFAULT false NOT NULL,
  "usa_precio_profesor" bool DEFAULT false NOT NULL
);

CREATE TABLE "disciplinas_imagenes" (
  "id_imagen" int8 DEFAULT nextval('disciplinas_imagenes_id_seq'::regclass) NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "imagen" varchar(255) NOT NULL,
  "orden" int4 DEFAULT 0 NOT NULL
);

CREATE TABLE "ejercicios" (
  "id_ejercicio" int8 DEFAULT nextval('ejercicios_id_seq'::regclass) NOT NULL,
  "nombre_e" varchar(255) NOT NULL,
  "id_categoria" int8 NOT NULL,
  "activo_e" bool DEFAULT true NOT NULL
);

CREATE TABLE "ficha_inscripcion_config" (
  "id" int4 DEFAULT 1 NOT NULL,
  "nombre_gimnasio" varchar(150) NOT NULL,
  "direccion" varchar(255) NOT NULL,
  "cuit" varchar(30) NOT NULL,
  "condiciones" text NOT NULL,
  "actualizado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "ficha_medica" (
  "id_ficha" int8 DEFAULT nextval('ficha_medica_id_ficha_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "altura" numeric(5,2),
  "peso" numeric(5,2),
  "grupo_sanguineo" varchar(10),
  "patologia_columna" bool DEFAULT false,
  "otras_patologias" bool DEFAULT false,
  "otras_patologias_det" varchar(255),
  "enf_cardiaca" bool DEFAULT false,
  "enf_cardiaca_det" varchar(255),
  "lesiones" bool DEFAULT false,
  "lesiones_det" varchar(255),
  "practica_deportes" bool DEFAULT false,
  "practica_deportes_det" varchar(255),
  "mareos" bool DEFAULT false,
  "dolor_cabeza" bool DEFAULT false,
  "desmayos" bool DEFAULT false,
  "hemorragias_nasales" bool DEFAULT false,
  "dolores_articulaciones" bool DEFAULT false,
  "pie_plano" bool DEFAULT false,
  "problemas_rodilla" bool DEFAULT false,
  "cirugias" bool DEFAULT false,
  "convulsiones" bool DEFAULT false,
  "problemas_respiratorios" bool DEFAULT false,
  "medicacion" bool DEFAULT false,
  "medicacion_det" varchar(255),
  "alergico" bool DEFAULT false,
  "alergico_det" varchar(255),
  "fecha_carga" date DEFAULT CURRENT_DATE,
  "patologia_columna_det" text,
  "mareos_det" text,
  "dolor_cabeza_det" text,
  "desmayos_det" text,
  "hemorragias_nasales_det" text,
  "dolores_articulaciones_det" text,
  "pie_plano_det" text,
  "problemas_rodilla_det" text,
  "cirugias_det" text,
  "convulsiones_det" text,
  "problemas_respiratorios_det" text
);

CREATE TABLE "horario_profesores" (
  "id_horario" int8 NOT NULL,
  "id_profesor" int8 NOT NULL,
  "creado_en" timestamp DEFAULT now()
);

CREATE TABLE "horarios" (
  "id_horario" int8 DEFAULT nextval('horarios_id_seq'::regclass) NOT NULL,
  "id_actividad" int8 NOT NULL,
  "dia_h" varchar(255) NOT NULL,
  "hora_h" time NOT NULL,
  "cupo_maximo" int8 NOT NULL,
  "cupo_actual" int8 NOT NULL,
  "id_profesor" int8
);

CREATE TABLE "huellas_cliente" (
  "id_huella" int8 DEFAULT nextval('huellas_cliente_id_huella_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "template_huella" text NOT NULL,
  "etiqueta" varchar(50),
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "inscripcion" (
  "id_inscripto" int8 DEFAULT nextval('inscripcion_id_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "id_actividad" int8 NOT NULL,
  "matricula" date,
  "fecha_inscripcion" date NOT NULL,
  "permiso_salida" bool,
  "permiso_fotos_redes" bool,
  "id_horario" int8
);

CREATE TABLE "lista_espera" (
  "id_espera" int8 DEFAULT nextval('lista_espera_id_espera_seq'::regclass) NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "id_actividad" int8,
  "id_horario" int8,
  "id_cliente" int8,
  "nombre" varchar(120) NOT NULL,
  "telefono" varchar(30),
  "mail" varchar(120),
  "dni" int4,
  "fecha_nac" date,
  "fecha_solicitud" date DEFAULT CURRENT_DATE NOT NULL,
  "estado" varchar(20) DEFAULT 'esperando'::character varying NOT NULL,
  "prioridad" int4 DEFAULT 0 NOT NULL,
  "fecha_contacto" date,
  "fecha_cierre" date,
  "notas" text,
  "id_usuario_carga" int8,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "matricula_precio" (
  "id_matricula_precio" int8 DEFAULT nextval('matricula_precio_id_matricula_precio_seq'::regclass) NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "anio" int4 NOT NULL,
  "monto" numeric(12,2),
  "creado_en" timestamp DEFAULT now() NOT NULL,
  "monto_1" numeric(12,2),
  "monto_2" numeric(12,2),
  "monto_3" numeric(12,2),
  "monto_4" numeric(12,2),
  "monto_5" numeric(12,2),
  "monto_6" numeric(12,2)
);

CREATE TABLE "matriculas" (
  "id_matricula" int8 DEFAULT nextval('matriculas_id_matricula_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "id_disciplina" int8 NOT NULL,
  "anio" int4 NOT NULL,
  "fecha_pago" date DEFAULT CURRENT_DATE NOT NULL,
  "monto" numeric(12,2) NOT NULL,
  "medio_pago" varchar(20) NOT NULL,
  "id_movimiento" int8,
  "id_usuario_cobro" int8,
  "observaciones" text,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "movimientos" (
  "id_movimiento" int8 NOT NULL,
  "id_categoria" int8 NOT NULL,
  "id_usuario" int8,
  "id_suscripcion" int8,
  "id_inscripto" int8,
  "tipo_m" varchar(10) NOT NULL,
  "origen_m" varchar(12) DEFAULT 'Manual'::character varying NOT NULL,
  "monto_m" numeric(12,2) NOT NULL,
  "descripcion_m" varchar(255),
  "medio_pago_m" varchar(20) DEFAULT 'Efectivo'::character varying NOT NULL,
  "fecha_m" date DEFAULT CURRENT_DATE NOT NULL,
  "anulado_m" bool DEFAULT false NOT NULL,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "permisos" (
  "id_permiso" int8 DEFAULT nextval('permisos_id_permiso_seq'::regclass) NOT NULL,
  "clave" varchar(50) NOT NULL,
  "modulo" varchar(30) NOT NULL,
  "descripcion" varchar(200)
);

CREATE TABLE "planes_nutricion" (
  "id_plan" int8 DEFAULT nextval('planes_nutricion_id_plan_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "id_usuario_nutricionista" int8,
  "archivo_pdf" varchar(255) NOT NULL,
  "nombre_original" varchar(255),
  "observaciones" text,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "precios" (
  "id_precio" int8 DEFAULT nextval('precios_id_seq'::regclass) NOT NULL,
  "precio_1" int8 NOT NULL,
  "precio_2" int8 NOT NULL,
  "precio_3" int8 NOT NULL,
  "precio_4" int8 NOT NULL,
  "precio_5" int8 NOT NULL,
  "precio_6" int8 NOT NULL,
  "precio_dia" int8 NOT NULL,
  "precio_1_debito" int8 DEFAULT 0 NOT NULL,
  "precio_2_debito" int8 DEFAULT 0 NOT NULL,
  "precio_3_debito" int8 DEFAULT 0 NOT NULL,
  "precio_4_debito" int8 DEFAULT 0 NOT NULL,
  "precio_5_debito" int8 DEFAULT 0 NOT NULL,
  "precio_6_debito" int8 DEFAULT 0 NOT NULL,
  "precio_dia_debito" int8 DEFAULT 0 NOT NULL,
  "precio_1_profesor" int8 DEFAULT 0 NOT NULL,
  "precio_2_profesor" int8 DEFAULT 0 NOT NULL,
  "precio_3_profesor" int8 DEFAULT 0 NOT NULL,
  "precio_4_profesor" int8 DEFAULT 0 NOT NULL,
  "precio_5_profesor" int8 DEFAULT 0 NOT NULL,
  "precio_6_profesor" int8 DEFAULT 0 NOT NULL
);

CREATE TABLE "profesores" (
  "id_profesor" int8 DEFAULT nextval('profesores_id_seq'::regclass) NOT NULL,
  "id_usuario" int8 NOT NULL,
  "nomap_p" varchar(255) NOT NULL,
  "huella_p" varchar(255) NOT NULL,
  "activo_p" bool NOT NULL,
  "porcentaje_p" int8 DEFAULT 20 NOT NULL,
  "telefono_p" varchar(20),
  "celular_p" varchar(20),
  "fecha_nac_p" date,
  "mail_p" varchar(255),
  "direccion_p" varchar(255),
  "fecha_entrega_ficha_medica" date,
  "venc_ficha_medica" date
);

CREATE TABLE "progreso" (
  "id_progreso" int8 DEFAULT nextval('progreso_id_seq'::regclass) NOT NULL,
  "id_rutina" int8 NOT NULL,
  "series_cliente" int8 NOT NULL,
  "repeticion_cliente" int8 NOT NULL,
  "peso_cliente" float8 NOT NULL,
  "fecha" date NOT NULL,
  "semana_p" int4 DEFAULT 1 NOT NULL
);

CREATE TABLE "reserva_musculacion" (
  "id_reserva_musculacion" int8 DEFAULT nextval('reserva_muscu_id_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "id_horario" int8 NOT NULL
);

CREATE TABLE "revisaciones_medicas" (
  "id_revision" int8 DEFAULT nextval('revisaciones_medicas_id_revision_seq'::regclass) NOT NULL,
  "id_cliente" int8 NOT NULL,
  "periodo" char(7) NOT NULL,
  "fecha_revision" date DEFAULT CURRENT_DATE NOT NULL,
  "resultado" varchar(30) DEFAULT 'apto'::character varying NOT NULL,
  "observaciones" text,
  "monto" numeric(12,2) NOT NULL,
  "medio_pago" varchar(20) NOT NULL,
  "id_movimiento" int8,
  "id_usuario_medico" int8,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "revision_precio" (
  "id_precio_revision" int8 DEFAULT nextval('revision_precio_id_precio_revision_seq'::regclass) NOT NULL,
  "monto" numeric(12,2) NOT NULL,
  "vigente_desde" date DEFAULT CURRENT_DATE NOT NULL,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "rol_permisos" (
  "id_rol" int8 NOT NULL,
  "id_permiso" int8 NOT NULL
);

CREATE TABLE "roles" (
  "id_rol" int8 DEFAULT nextval('roles_id_rol_seq'::regclass) NOT NULL,
  "nombre_rol" varchar(30) NOT NULL,
  "descripcion" varchar(200),
  "es_sistema" bool DEFAULT false NOT NULL,
  "activo" bool DEFAULT true NOT NULL,
  "creado_en" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "rutinas" (
  "id_rutina" int8 DEFAULT nextval('rutinas_id_seq'::regclass) NOT NULL,
  "dia_r" int8 NOT NULL,
  "id_ejercicio" int8 NOT NULL,
  "series_r" int8 NOT NULL,
  "repeticiones_r" int8 NOT NULL,
  "peso_r" float8 NOT NULL
);

CREATE TABLE "servicios" (
  "id_servicio" int8 DEFAULT nextval('servicios_id_seq'::regclass) NOT NULL,
  "nombre_s" varchar(255) NOT NULL,
  "descripcion_s" varchar(255) NOT NULL,
  "extra_s" varchar(255),
  "redes_s" varchar(255),
  "activo_s" bool DEFAULT true NOT NULL,
  "imagen_s" varchar(255)
);

CREATE TABLE "sueldos_pagados" (
  "id_sueldo" int4 DEFAULT nextval('sueldos_pagados_id_sueldo_seq'::regclass) NOT NULL,
  "id_profesor" int4 NOT NULL,
  "mes" char(7),
  "monto" numeric(12,2) NOT NULL,
  "medio_pago" varchar(50),
  "numero_comprobante" varchar(100),
  "observaciones" text,
  "fecha_pago" date NOT NULL,
  "creado_en" timestamp DEFAULT CURRENT_TIMESTAMP,
  "actualizado_en" timestamp DEFAULT CURRENT_TIMESTAMP,
  "fecha_desde" date,
  "fecha_hasta" date
);

CREATE TABLE "suscripciones" (
  "id_suscripcion" int8 DEFAULT nextval('suscripciones_id_seq'::regclass) NOT NULL,
  "id_inscripto" int8 NOT NULL,
  "pago_s" bool NOT NULL,
  "tipo_pago_s" varchar(255) NOT NULL,
  "fecha_s" date NOT NULL,
  "cantidad_dias" int8 NOT NULL,
  "inasistencias_s" int8 NOT NULL,
  "entradas_totales" int8 DEFAULT 0 NOT NULL,
  "entradas_restantes" int8 DEFAULT 0 NOT NULL,
  "con_profesor" bool
);

CREATE TABLE "usuarios" (
  "id_usuario" int8 DEFAULT nextval('usuarios_id_seq'::regclass) NOT NULL,
  "dni_u" int4 NOT NULL,
  "password_u" varchar(255) NOT NULL,
  "rol_u" varchar(255) NOT NULL,
  "activo_u" bool NOT NULL,
  "nombre_u" varchar(150)
);

CREATE TABLE "v_cupos_disponibles" (
  "id_horario" int8,
  "id_disciplina" int8,
  "disciplina" varchar(255),
  "actividad" varchar(255),
  "dia_h" varchar(255),
  "hora_h" time,
  "cupo_maximo" int8,
  "cupo_actual" int8,
  "lugares_libres" int8,
  "en_espera" int8
);

CREATE TABLE "v_lista_espera" (
  "id_espera" int8,
  "nombre" varchar(120),
  "telefono" varchar(30),
  "mail" varchar(120),
  "dni" int4,
  "disciplina" varchar(255),
  "actividad" varchar(255),
  "dia_h" varchar(255),
  "hora_h" time,
  "fecha_solicitud" date,
  "dias_esperando" int4,
  "estado" varchar(20),
  "prioridad" int4,
  "fecha_contacto" date,
  "notas" text,
  "es_cliente" bool,
  "posicion" int8
);

CREATE TABLE "v_matriculas_estado" (
  "id_cliente" int8,
  "nomap_c" varchar(255),
  "dni_u" int4,
  "telefono_c" varchar(20),
  "id_disciplina" int8,
  "disciplina" varchar(255),
  "anio_actual" int4,
  "cantidad_dias" int8,
  "fecha_pago" date,
  "monto" numeric(12,2),
  "medio_pago" varchar(20),
  "paga" bool,
  "monto_vigente" numeric,
  "fecha_vencimiento" date
);

CREATE TABLE "v_planes_nutricion_estado" (
  "id_cliente" int8,
  "nomap_c" varchar(255),
  "dni_u" int4,
  "telefono_c" varchar(20),
  "id_plan" int8,
  "archivo_pdf" varchar(255),
  "nombre_original" varchar(255),
  "observaciones" text,
  "fecha_ultimo_plan" timestamp,
  "tiene_plan" bool
);

CREATE TABLE "v_profesores_contrato" (
  "id_profesor" int8,
  "nomap_p" varchar(255),
  "activo_p" bool,
  "id_contrato" int8,
  "fecha_alta" date,
  "duracion_meses" int4,
  "fecha_vencimiento" date,
  "estado" varchar(20),
  "dias_para_vencer" int4,
  "condiciones" json
);

CREATE TABLE "v_revisiones_estado" (
  "id_cliente" int8,
  "nomap_c" varchar(255),
  "dni_u" int4,
  "telefono_c" varchar(20),
  "fecha_nac_c" date,
  "ultima_revision" date,
  "ultimo_periodo" char(7),
  "ultimo_resultado" varchar(30),
  "dias_desde_ultima" int4,
  "al_dia" bool,
  "monto_vigente" numeric(12,2),
  "matricula_paga" bool,
  "ultima_matricula" date
);

CREATE TABLE "v_roles_permisos" (
  "id_rol" int8,
  "nombre_rol" varchar(30),
  "descripcion" varchar(200),
  "es_sistema" bool,
  "activo" bool,
  "usuarios" int8,
  "permisos" json
);

CREATE TABLE "v_usuarios_admin" (
  "id_usuario" int8,
  "dni_u" int4,
  "rol_u" varchar(255),
  "activo_u" bool,
  "rol_descripcion" varchar(200),
  "nombre" varchar,
  "tipo" text,
  "cantidad_permisos" int8
);

ALTER TABLE "actividades" ADD CONSTRAINT "Actividades_pkey" PRIMARY KEY (id_actividad);
ALTER TABLE "asistencia" ADD CONSTRAINT "Asistencia_pkey" PRIMARY KEY (id_asistencia);
ALTER TABLE "clientes" ADD CONSTRAINT "Clientes_pkey" PRIMARY KEY (id_cliente);
ALTER TABLE "cronograma" ADD CONSTRAINT "Cronograma_pkey" PRIMARY KEY (id_cronograma);
ALTER TABLE "disciplinas" ADD CONSTRAINT "Disciplinas_pkey" PRIMARY KEY (id_disciplina);
ALTER TABLE "ejercicios" ADD CONSTRAINT "Ejercicios_pkey" PRIMARY KEY (id_ejercicio);
ALTER TABLE "horarios" ADD CONSTRAINT "Horarios_pkey" PRIMARY KEY (id_horario);
ALTER TABLE "inscripcion" ADD CONSTRAINT "Inscripcion_pkey" PRIMARY KEY (id_inscripto);
ALTER TABLE "precios" ADD CONSTRAINT "Precios_pkey" PRIMARY KEY (id_precio);
ALTER TABLE "profesores" ADD CONSTRAINT "Profesores_pkey" PRIMARY KEY (id_profesor);
ALTER TABLE "progreso" ADD CONSTRAINT "Progreso_pkey" PRIMARY KEY (id_progreso);
ALTER TABLE "reserva_musculacion" ADD CONSTRAINT "Reserva_Musculacion_pkey" PRIMARY KEY (id_reserva_musculacion);
ALTER TABLE "rutinas" ADD CONSTRAINT "Rutinas_pkey" PRIMARY KEY (id_rutina);
ALTER TABLE "suscripciones" ADD CONSTRAINT "Suscripciones_pkey" PRIMARY KEY (id_suscripcion);
ALTER TABLE "usuarios" ADD CONSTRAINT "Usuarios_pkey" PRIMARY KEY (id_usuario);
ALTER TABLE "asistencia_cliente" ADD CONSTRAINT "asistencia_cliente_pkey" PRIMARY KEY (id_asistencia);
ALTER TABLE "asistencia_profesor" ADD CONSTRAINT "asistencia_profesor_pkey" PRIMARY KEY (id_horario, id_profesor, fecha);
ALTER TABLE "categorias_ejercicio" ADD CONSTRAINT "categorias_ejercicio_pkey" PRIMARY KEY (id_categoria);
ALTER TABLE "categorias_movimiento" ADD CONSTRAINT "categorias_movimiento_pkey" PRIMARY KEY (id_categoria);
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "contrato_condiciones_pkey" PRIMARY KEY (id_condicion);
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_profesor_pkey" PRIMARY KEY (id_contrato);
ALTER TABLE "disciplinas_imagenes" ADD CONSTRAINT "disciplinas_imagenes_pkey" PRIMARY KEY (id_imagen);
ALTER TABLE "ficha_inscripcion_config" ADD CONSTRAINT "ficha_inscripcion_config_pkey" PRIMARY KEY (id);
ALTER TABLE "ficha_medica" ADD CONSTRAINT "ficha_medica_pkey" PRIMARY KEY (id_ficha);
ALTER TABLE "horario_profesores" ADD CONSTRAINT "horario_profesores_pkey" PRIMARY KEY (id_horario, id_profesor);
ALTER TABLE "huellas_cliente" ADD CONSTRAINT "huellas_cliente_pkey" PRIMARY KEY (id_huella);
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_pkey" PRIMARY KEY (id_espera);
ALTER TABLE "matricula_precio" ADD CONSTRAINT "matricula_precio_pkey" PRIMARY KEY (id_matricula_precio);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_pkey" PRIMARY KEY (id_matricula);
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_pkey" PRIMARY KEY (id_movimiento);
ALTER TABLE "permisos" ADD CONSTRAINT "permisos_pkey" PRIMARY KEY (id_permiso);
ALTER TABLE "planes_nutricion" ADD CONSTRAINT "planes_nutricion_pkey" PRIMARY KEY (id_plan);
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revisaciones_medicas_pkey" PRIMARY KEY (id_revision);
ALTER TABLE "revision_precio" ADD CONSTRAINT "revision_precio_pkey" PRIMARY KEY (id_precio_revision);
ALTER TABLE "rol_permisos" ADD CONSTRAINT "rol_permisos_pkey" PRIMARY KEY (id_rol, id_permiso);
ALTER TABLE "roles" ADD CONSTRAINT "roles_pkey" PRIMARY KEY (id_rol);
ALTER TABLE "servicios" ADD CONSTRAINT "servicios_pkey" PRIMARY KEY (id_servicio);
ALTER TABLE "sueldos_pagados" ADD CONSTRAINT "sueldos_pagados_pkey" PRIMARY KEY (id_sueldo);
ALTER TABLE "clientes" ADD CONSTRAINT "Clientes_id_usuario_key" UNIQUE (id_usuario);
ALTER TABLE "profesores" ADD CONSTRAINT "Profesores_id_usuario_key" UNIQUE (id_usuario);
ALTER TABLE "categorias_ejercicio" ADD CONSTRAINT "categorias_ejercicio_nombre_categoria_key" UNIQUE (nombre_categoria);
ALTER TABLE "categorias_movimiento" ADD CONSTRAINT "categorias_movimiento_nombre_cm_tipo_cm_key" UNIQUE (nombre_cm, tipo_cm);
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_pin_acceso_c_unique" UNIQUE (pin_acceso_c);
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_llave_acceso_c_unique" UNIQUE (llave_acceso_c);
ALTER TABLE "ficha_medica" ADD CONSTRAINT "ficha_medica_id_cliente_unique" UNIQUE (id_cliente);
ALTER TABLE "permisos" ADD CONSTRAINT "permisos_clave_key" UNIQUE (clave);
ALTER TABLE "progreso" ADD CONSTRAINT "progreso_rutina_semana_unique" UNIQUE (id_rutina, semana_p);
ALTER TABLE "roles" ADD CONSTRAINT "roles_nombre_rol_key" UNIQUE (nombre_rol);
ALTER TABLE "sueldos_pagados" ADD CONSTRAINT "unique_profesor_mes" UNIQUE (id_profesor, mes);
ALTER TABLE "sueldos_pagados" ADD CONSTRAINT "unique_profesor_rango" UNIQUE (id_profesor, fecha_desde, fecha_hasta);
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "uq_condicion_disciplina" UNIQUE (id_contrato, id_disciplina);
ALTER TABLE "matriculas" ADD CONSTRAINT "uq_matricula" UNIQUE (id_cliente, id_disciplina, anio);
ALTER TABLE "matricula_precio" ADD CONSTRAINT "uq_matricula_precio" UNIQUE (id_disciplina, anio);
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "uq_revision_cliente_periodo" UNIQUE (id_cliente, periodo);
ALTER TABLE "cronograma" ADD CONSTRAINT "Cronograma_mes_C_check" CHECK (((mes_c)::text = ANY ((ARRAY['Enero'::character varying, 'Febrero'::character varying, 'Marzo'::character varying, 'Abril'::character varying, 'Mayo'::character varying, 'Junio'::character varying, 'Julio'::character varying, 'Agosto'::character varying, 'Septiembre'::character varying, 'Octubre'::character varying, 'Noviembre'::character varying, 'Diciembre'::character varying])::text[])));
ALTER TABLE "horarios" ADD CONSTRAINT "Horarios_dia_H_check" CHECK (((dia_h)::text = ANY ((ARRAY['Lunes'::character varying, 'Martes'::character varying, 'Miercoles'::character varying, 'Jueves'::character varying, 'Viernes'::character varying, 'Sabado'::character varying])::text[])));
ALTER TABLE "suscripciones" ADD CONSTRAINT "Suscripciones_tipo_pago_S_check" CHECK (((tipo_pago_s)::text = ANY ((ARRAY['efectivo'::character varying, 'transferencia'::character varying, 'tarjeta'::character varying, 'mercadopago'::character varying])::text[])));
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_tipo_a_check" CHECK (((tipo_a)::text = ANY ((ARRAY['fijo'::character varying, 'variable'::character varying])::text[])));
ALTER TABLE "asistencia_cliente" ADD CONSTRAINT "asistencia_cliente_metodo_check" CHECK (((metodo)::text = ANY ((ARRAY['huella'::character varying, 'pin'::character varying, 'llave'::character varying])::text[])));
ALTER TABLE "categorias_movimiento" ADD CONSTRAINT "categorias_movimiento_tipo_cm_check" CHECK (((tipo_cm)::text = ANY ((ARRAY['Ingreso'::character varying, 'Egreso'::character varying])::text[])));
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_tipo_baja_check" CHECK (((tipo_baja)::text = ANY ((ARRAY['manual'::character varying, 'automatica'::character varying])::text[])));
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "condiciones_modalidad_check" CHECK (((modalidad)::text = ANY ((ARRAY['porcentaje'::character varying, 'por_hora'::character varying, 'monto_fijo'::character varying])::text[])));
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "condiciones_porcentaje_check" CHECK ((((modalidad)::text <> 'porcentaje'::text) OR (valor <= (100)::numeric)));
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "condiciones_valor_check" CHECK ((valor > (0)::numeric));
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_baja_coherente_check" CHECK (((((estado)::text = 'vigente'::text) AND (fecha_baja IS NULL) AND (tipo_baja IS NULL)) OR (((estado)::text <> 'vigente'::text) AND (fecha_baja IS NOT NULL) AND (tipo_baja IS NOT NULL))));
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_estado_check" CHECK (((estado)::text = ANY ((ARRAY['vigente'::character varying, 'vencido'::character varying, 'rescindido'::character varying])::text[])));
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_fechas_check" CHECK (((fecha_vencimiento IS NULL) OR (fecha_vencimiento >= fecha_alta)));
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_tipo_baja_check" CHECK (((tipo_baja IS NULL) OR ((tipo_baja)::text = ANY ((ARRAY['automatica'::character varying, 'manual'::character varying])::text[]))));
ALTER TABLE "disciplinas" ADD CONSTRAINT "disciplinas_tipo_d_check" CHECK (((tipo_d)::text = ANY ((ARRAY['musculacion'::character varying, 'horario_fijo'::character varying])::text[])));
ALTER TABLE "lista_espera" ADD CONSTRAINT "espera_cierre_check" CHECK (((((estado)::text = ANY ((ARRAY['esperando'::character varying, 'contactado'::character varying])::text[])) AND (fecha_cierre IS NULL)) OR (((estado)::text = ANY ((ARRAY['inscripto'::character varying, 'desistio'::character varying, 'vencido'::character varying])::text[])) AND (fecha_cierre IS NOT NULL))));
ALTER TABLE "lista_espera" ADD CONSTRAINT "espera_estado_check" CHECK (((estado)::text = ANY ((ARRAY['esperando'::character varying, 'contactado'::character varying, 'inscripto'::character varying, 'desistio'::character varying, 'vencido'::character varying])::text[])));
ALTER TABLE "ficha_inscripcion_config" ADD CONSTRAINT "ficha_inscripcion_config_id_check" CHECK ((id = 1));
ALTER TABLE "matriculas" ADD CONSTRAINT "matricula_anio_check" CHECK (((anio >= 2020) AND (anio <= 2100)));
ALTER TABLE "matriculas" ADD CONSTRAINT "matricula_medio_pago_check" CHECK (((medio_pago)::text = ANY ((ARRAY['Efectivo'::character varying, 'Debito'::character varying, 'Transferencia'::character varying, 'Credito'::character varying, 'Otro'::character varying])::text[])));
ALTER TABLE "matricula_precio" ADD CONSTRAINT "matricula_precio_anio_check" CHECK (((anio >= 2020) AND (anio <= 2100)));
ALTER TABLE "matricula_precio" ADD CONSTRAINT "matricula_precio_monto_check" CHECK ((monto > (0)::numeric));
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_monto_check" CHECK ((monto > (0)::numeric));
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_medio_pago_m_check" CHECK (((medio_pago_m)::text = ANY ((ARRAY['Efectivo'::character varying, 'Debito'::character varying, 'Transferencia'::character varying, 'Credito'::character varying, 'Otro'::character varying])::text[])));
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_monto_m_check" CHECK ((monto_m > (0)::numeric));
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_origen_m_check" CHECK (((origen_m)::text = ANY ((ARRAY['Manual'::character varying, 'Automatico'::character varying])::text[])));
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_tipo_m_check" CHECK (((tipo_m)::text = ANY ((ARRAY['Ingreso'::character varying, 'Egreso'::character varying])::text[])));
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revision_medio_pago_check" CHECK (((medio_pago)::text = ANY ((ARRAY['Efectivo'::character varying, 'Debito'::character varying, 'Transferencia'::character varying, 'Credito'::character varying, 'Otro'::character varying])::text[])));
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revision_monto_check" CHECK ((monto > (0)::numeric));
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revision_periodo_check" CHECK ((periodo ~ '^\d{4}-\d{2}$'::text));
ALTER TABLE "revision_precio" ADD CONSTRAINT "revision_precio_monto_check" CHECK ((monto > (0)::numeric));
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revision_resultado_check" CHECK (((resultado)::text = ANY (ARRAY[('apto'::character varying)::text, ('apto_con_observaciones'::character varying)::text, ('no_apto'::character varying)::text])));
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_id_disciplina_foreign" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "asistencia_cliente" ADD CONSTRAINT "asistencia_cliente_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente);
ALTER TABLE "asistencia_cliente" ADD CONSTRAINT "asistencia_cliente_id_suscripcion_fkey" FOREIGN KEY (id_suscripcion) REFERENCES suscripciones(id_suscripcion);
ALTER TABLE "asistencia" ADD CONSTRAINT "asistencia_id_profesor_foreign" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "asistencia_profesor" ADD CONSTRAINT "asistencia_profesor_id_horario_fkey" FOREIGN KEY (id_horario) REFERENCES horarios(id_horario) ON DELETE CASCADE;
ALTER TABLE "asistencia_profesor" ADD CONSTRAINT "asistencia_profesor_id_profesor_fkey" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON DELETE CASCADE;
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_id_usuario_foreign" FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "contrato_condiciones_id_contrato_fkey" FOREIGN KEY (id_contrato) REFERENCES contratos_profesor(id_contrato) ON DELETE CASCADE;
ALTER TABLE "contrato_condiciones" ADD CONSTRAINT "contrato_condiciones_id_disciplina_fkey" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina);
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_profesor_id_profesor_fkey" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor);
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_profesor_id_usuario_alta_fkey" FOREIGN KEY (id_usuario_alta) REFERENCES usuarios(id_usuario);
ALTER TABLE "contratos_profesor" ADD CONSTRAINT "contratos_profesor_id_usuario_baja_fkey" FOREIGN KEY (id_usuario_baja) REFERENCES usuarios(id_usuario);
ALTER TABLE "cronograma" ADD CONSTRAINT "cronograma_id_cliente_foreign" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "cronograma" ADD CONSTRAINT "cronograma_id_profesor_foreign" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "cronograma" ADD CONSTRAINT "cronograma_id_rutina_foreign" FOREIGN KEY (id_rutina) REFERENCES rutinas(id_rutina) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "disciplinas_imagenes" ADD CONSTRAINT "disciplinas_imagenes_id_disciplina_fkey" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina) ON DELETE CASCADE;
ALTER TABLE "ejercicios" ADD CONSTRAINT "ejercicios_id_categoria_fkey" FOREIGN KEY (id_categoria) REFERENCES categorias_ejercicio(id_categoria) ON DELETE RESTRICT;
ALTER TABLE "ficha_medica" ADD CONSTRAINT "ficha_medica_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "sueldos_pagados" ADD CONSTRAINT "fk_profesor" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON DELETE RESTRICT;
ALTER TABLE "horario_profesores" ADD CONSTRAINT "horario_profesores_id_horario_fkey" FOREIGN KEY (id_horario) REFERENCES horarios(id_horario) ON DELETE CASCADE;
ALTER TABLE "horario_profesores" ADD CONSTRAINT "horario_profesores_id_profesor_fkey" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON DELETE CASCADE;
ALTER TABLE "horarios" ADD CONSTRAINT "horarios_id_actividad_foreign" FOREIGN KEY (id_actividad) REFERENCES actividades(id_actividad) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "horarios" ADD CONSTRAINT "horarios_id_profesor_foreign" FOREIGN KEY (id_profesor) REFERENCES profesores(id_profesor) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE "huellas_cliente" ADD CONSTRAINT "huellas_cliente_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente) ON DELETE CASCADE;
ALTER TABLE "inscripcion" ADD CONSTRAINT "inscripcion_id_actividad_foreign" FOREIGN KEY (id_actividad) REFERENCES actividades(id_actividad) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "inscripcion" ADD CONSTRAINT "inscripcion_id_cliente_foreign" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "inscripcion" ADD CONSTRAINT "inscripcion_id_horario_fkey" FOREIGN KEY (id_horario) REFERENCES horarios(id_horario) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_id_actividad_fkey" FOREIGN KEY (id_actividad) REFERENCES actividades(id_actividad);
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente);
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_id_disciplina_fkey" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina);
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_id_horario_fkey" FOREIGN KEY (id_horario) REFERENCES horarios(id_horario);
ALTER TABLE "lista_espera" ADD CONSTRAINT "lista_espera_id_usuario_carga_fkey" FOREIGN KEY (id_usuario_carga) REFERENCES usuarios(id_usuario);
ALTER TABLE "matricula_precio" ADD CONSTRAINT "matricula_precio_id_disciplina_fkey" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_id_disciplina_fkey" FOREIGN KEY (id_disciplina) REFERENCES disciplinas(id_disciplina);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_id_movimiento_fkey" FOREIGN KEY (id_movimiento) REFERENCES movimientos(id_movimiento);
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_id_usuario_cobro_fkey" FOREIGN KEY (id_usuario_cobro) REFERENCES usuarios(id_usuario);
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_id_categoria_fkey" FOREIGN KEY (id_categoria) REFERENCES categorias_movimiento(id_categoria);
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_id_inscripto_fkey" FOREIGN KEY (id_inscripto) REFERENCES inscripcion(id_inscripto);
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_id_suscripcion_fkey" FOREIGN KEY (id_suscripcion) REFERENCES suscripciones(id_suscripcion);
ALTER TABLE "movimientos" ADD CONSTRAINT "movimientos_id_usuario_fkey" FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario);
ALTER TABLE "planes_nutricion" ADD CONSTRAINT "planes_nutricion_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente);
ALTER TABLE "planes_nutricion" ADD CONSTRAINT "planes_nutricion_id_usuario_nutricionista_fkey" FOREIGN KEY (id_usuario_nutricionista) REFERENCES usuarios(id_usuario);
ALTER TABLE "profesores" ADD CONSTRAINT "profesores_id_usuario_foreign" FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "progreso" ADD CONSTRAINT "progreso_id_rutina_foreign" FOREIGN KEY (id_rutina) REFERENCES rutinas(id_rutina) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "reserva_musculacion" ADD CONSTRAINT "reserva_musculacion_id_cliente_foreign" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "reserva_musculacion" ADD CONSTRAINT "reserva_musculacion_id_horario_foreign" FOREIGN KEY (id_horario) REFERENCES horarios(id_horario) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revisaciones_medicas_id_cliente_fkey" FOREIGN KEY (id_cliente) REFERENCES clientes(id_cliente);
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revisaciones_medicas_id_movimiento_fkey" FOREIGN KEY (id_movimiento) REFERENCES movimientos(id_movimiento);
ALTER TABLE "revisaciones_medicas" ADD CONSTRAINT "revisaciones_medicas_id_usuario_medico_fkey" FOREIGN KEY (id_usuario_medico) REFERENCES usuarios(id_usuario);
ALTER TABLE "rol_permisos" ADD CONSTRAINT "rol_permisos_id_permiso_fkey" FOREIGN KEY (id_permiso) REFERENCES permisos(id_permiso) ON DELETE CASCADE;
ALTER TABLE "rol_permisos" ADD CONSTRAINT "rol_permisos_id_rol_fkey" FOREIGN KEY (id_rol) REFERENCES roles(id_rol) ON DELETE CASCADE;
ALTER TABLE "rutinas" ADD CONSTRAINT "rutinas_id_ejercicio_foreign" FOREIGN KEY (id_ejercicio) REFERENCES ejercicios(id_ejercicio) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_id_inscripto_foreign" FOREIGN KEY (id_inscripto) REFERENCES inscripcion(id_inscripto) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_rol_u_fkey" FOREIGN KEY (rol_u) REFERENCES roles(nombre_rol) ON UPDATE CASCADE;

CREATE INDEX idx_espera_disciplina ON public.lista_espera USING btree (id_disciplina);
CREATE INDEX idx_espera_estado ON public.lista_espera USING btree (estado);
CREATE INDEX idx_espera_horario ON public.lista_espera USING btree (id_horario);
CREATE UNIQUE INDEX uq_espera_activa ON public.lista_espera USING btree (id_disciplina, COALESCE(id_horario, (0)::bigint), COALESCE(dni, 0)) WHERE (((estado)::text = ANY ((ARRAY['esperando'::character varying, 'contactado'::character varying])::text[])) AND (dni IS NOT NULL));
CREATE INDEX idx_asistencia_cliente_cliente ON public.asistencia_cliente USING btree (id_cliente, fecha_hora DESC);
CREATE INDEX idx_movimientos_fecha ON public.movimientos USING btree (fecha_m DESC);
CREATE INDEX idx_movimientos_tipo ON public.movimientos USING btree (tipo_m, fecha_m DESC);
CREATE INDEX idx_movimientos_activo ON public.movimientos USING btree (fecha_m DESC) WHERE (anulado_m = false);
CREATE INDEX idx_sueldos_mes ON public.sueldos_pagados USING btree (mes);
CREATE INDEX idx_sueldos_profesor ON public.sueldos_pagados USING btree (id_profesor);
CREATE INDEX idx_sueldos_fecha ON public.sueldos_pagados USING btree (fecha_pago DESC);
CREATE INDEX idx_usuarios_rol ON public.usuarios USING btree (rol_u);
CREATE UNIQUE INDEX uq_contrato_vigente ON public.contratos_profesor USING btree (id_profesor) WHERE ((estado)::text = 'vigente'::text);
CREATE INDEX idx_contratos_profesor ON public.contratos_profesor USING btree (id_profesor);
CREATE INDEX idx_contratos_vto ON public.contratos_profesor USING btree (fecha_vencimiento) WHERE ((estado)::text = 'vigente'::text);
CREATE INDEX idx_condiciones_contrato ON public.contrato_condiciones USING btree (id_contrato);
CREATE INDEX idx_huellas_cliente_cliente ON public.huellas_cliente USING btree (id_cliente);
CREATE INDEX idx_revision_periodo ON public.revisaciones_medicas USING btree (periodo);
CREATE INDEX idx_revision_cliente ON public.revisaciones_medicas USING btree (id_cliente);
CREATE INDEX idx_matriculas_cliente ON public.matriculas USING btree (id_cliente);
CREATE INDEX idx_matriculas_anio ON public.matriculas USING btree (anio);

-- Aplicado en prod el 2026-12-17 (migracion/limpieza_2026-12-17.sql)
ALTER TABLE usuarios ADD CONSTRAINT usuarios_dni_u_key UNIQUE (dni_u);

-- scripts/crear_inscripcion_horarios.mjs
CREATE TABLE inscripcion_horarios (
  id_inscripto int8 NOT NULL REFERENCES inscripcion(id_inscripto) ON UPDATE CASCADE ON DELETE CASCADE,
  id_horario   int8 NOT NULL REFERENCES horarios(id_horario)      ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (id_inscripto, id_horario)
);
CREATE INDEX idx_inscripcion_horarios_horario ON inscripcion_horarios (id_horario);
CREATE OR REPLACE FUNCTION sync_inscripcion_horario_principal() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.id_horario IS NOT NULL THEN
    INSERT INTO inscripcion_horarios (id_inscripto, id_horario)
    VALUES (NEW.id_inscripto, NEW.id_horario) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER trg_inscripcion_horario_principal AFTER INSERT ON inscripcion
  FOR EACH ROW EXECUTE FUNCTION sync_inscripcion_horario_principal();
