SELECT DISTINCT
    k.order_id AS order_id,
    j.operating_zone_id AS operating_zone_id,
    j.operating_zone_id || ' ' || j.description AS zona_operativa_desc,
    a.operating_unit_id AS operating_unit_id,
    q.name AS desunidad,
    a.subscriber_id AS contrato,
    c.product_id AS producto,
    direc.address AS direccion,
    barrio.description AS barrio,
    CASE
        WHEN direc.is_urban = 'Y' THEN 'URBANO'
        WHEN direc.is_urban = 'N' THEN 'RURAL'
        ELSE 'No Definido'
    END AS zona_geografica,
    e.catedesc AS categoria,
    f.sucadesc AS subcategoria,
    g.ciclcodi AS ciclo,
    g.cicldesc AS descripcion_ciclo,
    d.emsscoem AS medidor,
    (CASE
        WHEN b.description LIKE '%ESPECIAL%' THEN 'SUSPENSIÓN, RECONEXIONES Y SEGUIMIENTO A LA SUSPENSIÓN ESPECIAL'
        WHEN b.description LIKE '%SUSPEN%' THEN DECODE(direc.is_urban, 'Y', 'SUSPENSIÓN, RECONEXIÓN DEL SERVICIO Y SEGUIMIENTO A LA SUSPENSIÓN URBANA', 'SUSPENSIÓN, RECONEXIÓN DEL SERVICIO Y SEGUIMIENTO A LA SUSPENSIÓN RURAL')
        WHEN b.description LIKE '%RECONEX%' THEN DECODE(direc.is_urban, 'Y', 'SUSPENSIÓN, RECONEXIÓN DEL SERVICIO Y SEGUIMIENTO A LA SUSPENSIÓN URBANA', 'SUSPENSIÓN, RECONEXIÓN DEL SERVICIO Y SEGUIMIENTO A LA SUSPENSIÓN RURAL')
        WHEN b.description LIKE '%VISITA%' THEN
            CASE
                WHEN UPPER(come.comentario) LIKE '%U.R.E%' OR UPPER(come.comentario) LIKE '%URE%'
                THEN DECODE(direc.is_urban, 'Y', 'VISITAS URBANA PARA ACOGERSE A PLANES DE PAGO PARCIAL, TOTAL, DIFERIDO O FINANCIACIÓN', 'VISITA RURAL PARA ACOGERSE A PLANES DE PAGO PARCIAL, TOTAL, DIFERIDO O FINANCIACIÓN')
                ELSE DECODE(direc.is_urban, 'Y', 'VISITAS ANUNCIANDO LA SUSPENSIÓN URBANA', 'VISITAS ANUNCIANDO LA SUSPENSIÓN RURAL')
            END
        ELSE 'OTRO'
    END) AS actividad_clasificada,
    (CASE
        WHEN b.description LIKE '%ESPECIAL%' THEN
            CASE WHEN b.description LIKE '%SUSPEN%' THEN 'SUSPENSIONES ESPECIALES' ELSE 'RECONEXIONES ESPECIALES' END
        WHEN b.description LIKE '%SUSPEN%' THEN 'SUSPENSION'
        WHEN b.description LIKE '%RECO%' THEN 'RECONEXION'
        ELSE 'VISITAS RECUPERACION CARTERA'
    END) AS actividad_folio,
    b.description AS actividad_desc,
    k.order_status_id AS estado_orden_id,
    es.description AS estado_orden,
    p.description AS estado_causal,
    come.comentario AS comentario_ure,
    r.person_id AS cod_tecnico,
    r.name_ AS nombre_tecnico,
    sc.user_id AS usuario_legaliza,
    k.assigned_date AS fecha_asignacion,
    k.legalization_date AS fecha_legalizacion,
    k.exec_initial_date AS inicio_ejecucion,
    k.execution_final_date AS final_ejecucion,
    k.stat_chg_date AS fecha_cambio_estado,
    TRUNC(l.pagofepa) AS fecha_pago,
    TRUNC(l.pagofegr) AS fecha_aplicacion,
    CASE
        WHEN b.description LIKE '%RECONEX%' OR b.description LIKE '%RECO%' THEN 0
        ELSE NVL(l.vlrpago, 0)
    END AS valor_pago,
    CASE WHEN l.pagobanc IS NOT NULL THEN l.pagobanc || ' - ' || m.bancnomb ELSE NULL END AS banco,
    CASE WHEN l.pagosuba IS NOT NULL THEN l.pagosuba || ' - ' || n.subanomb ELSE NULL END AS sucursal,
    NVL((
        SELECT SUM(DECODE(ff.difesign, 'DB', ff.difevatd, 'CR', -ff.difevatd))
        FROM open.diferido ff
        INNER JOIN open.cc_financing_request ff1 ON ff.difecofi = ff1.financing_id
        WHERE ff1.subscription_id = c.product_id
          AND ff.difefein >= TO_DATE(:fecha_ini, 'DD/MM/YYYY')
          AND ff.difefein <  TO_DATE(:fecha_fin, 'DD/MM/YYYY')
    ), 0) AS valor_financiado
FROM OPEN.or_order k
LEFT JOIN open.or_order_activity a ON k.order_id = a.order_id
INNER JOIN open.ge_items b ON a.activity_id = b.items_id
INNER JOIN open.or_order_status es ON es.order_status_id = k.order_status_id
INNER JOIN open.pr_product c ON c.product_id = a.subscription_id
LEFT JOIN open.ab_address direc ON direc.address_id = a.address_id
LEFT JOIN open.ge_geogra_location barrio ON direc.neighborthood_id = barrio.geograp_location_id
LEFT JOIN (
    SELECT order_id, MAX(order_comment) AS comentario
    FROM open.or_order_comment
    WHERE UPPER(order_comment) LIKE '%URE%' OR UPPER(order_comment) LIKE '%U.R.E%'
    GROUP BY order_id
) come ON come.order_id = a.order_id
LEFT JOIN open.elmesesu d ON d.emsssesu = c.product_id AND SYSDATE BETWEEN d.emssfein AND d.emssfere
INNER JOIN open.categori e ON e.catecodi = c.category_id
INNER JOIN open.subcateg f ON f.sucacate = c.category_id AND f.sucacodi = c.subcategory_id
INNER JOIN open.suscripc h ON h.susccodi = a.subscription_id
INNER JOIN open.ciclo g ON g.ciclcico = h.susccicl
INNER JOIN open.ge_sectorope_zona i ON i.id_sector_operativo = k.operating_sector_id
INNER JOIN open.or_operating_zone j ON j.operating_zone_id = i.id_zona_operativa
LEFT JOIN open.ge_causal p ON p.causal_id = k.causal_id
INNER JOIN open.or_operating_unit q ON q.operating_unit_id = a.operating_unit_id
LEFT JOIN open.or_order_person o ON o.order_id = k.order_id
LEFT JOIN open.ge_person r ON r.person_id = o.person_id
LEFT JOIN open.or_order_stat_change sc ON sc.action_id = 107 AND sc.order_id = a.order_id
OUTER APPLY (
    SELECT *
    FROM (
        SELECT
            p.pagosusc,
            p.pagobanc,
            p.pagosuba,
            p.pagofepa,
            p.pagofegr,
            p.pagovapa AS vlrpago
        FROM open.pagos p
        WHERE p.pagosusc = c.product_id
          AND b.description NOT LIKE '%RECONEX%'
          AND b.description NOT LIKE '%RECO%'
          AND p.pagofepa >= NVL(k.execution_final_date, k.legalization_date)
          AND p.pagofepa <  TO_DATE(:fecha_fin, 'DD/MM/YYYY') + 1
          AND NOT EXISTS (
              SELECT 1
              FROM open.or_order k2
              INNER JOIN open.or_order_activity a2 ON k2.order_id = a2.order_id
              INNER JOIN open.ge_items b2 ON a2.activity_id = b2.items_id
              WHERE a2.subscription_id = c.product_id
                AND k2.order_id <> k.order_id
                AND (b2.description LIKE '%SEGUIM%' OR b2.description LIKE '%RECONEX%')
                AND NVL(k2.execution_final_date, k2.legalization_date) > NVL(k.execution_final_date, k.legalization_date)
                AND NVL(k2.execution_final_date, k2.legalization_date) <= p.pagofepa
                AND b.description LIKE '%SUSPEN%'
                AND b.description NOT LIKE '%SEGUIM%'
          )
        ORDER BY p.pagofepa ASC, p.rowid ASC
    )
    WHERE ROWNUM = 1
) l
LEFT JOIN open.banco m ON m.banccodi = l.pagobanc
LEFT JOIN open.sucubanc n ON n.subabanc = m.banccodi AND n.subacodi = l.pagosuba
WHERE
    j.operating_zone_id IN (__ZONAS_PLACEHOLDER__)
    AND a.operating_unit_id IN (__CUADRILLAS_PLACEHOLDER__)
    AND a.activity_id IN (
        SELECT items_id
        FROM open.ge_items
        WHERE item_classif_id = 2
          AND measure_unit_id = 5
          AND (description LIKE '%SUSPEN%' OR description LIKE '%RECONEX%' OR description LIKE '%RECUPE%')
    )
    AND (
        (k.legalization_date >= TO_DATE(:fecha_ini, 'DD/MM/YYYY') AND k.legalization_date < TO_DATE(:fecha_fin, 'DD/MM/YYYY'))
        OR
        (k.legalization_date IS NULL AND k.assigned_date >= TO_DATE(:fecha_ini, 'DD/MM/YYYY') AND k.assigned_date < TO_DATE(:fecha_fin, 'DD/MM/YYYY'))
        OR
        (k.stat_chg_date >= TO_DATE(:fecha_ini, 'DD/MM/YYYY') AND k.stat_chg_date < TO_DATE(:fecha_fin, 'DD/MM/YYYY'))
    )

