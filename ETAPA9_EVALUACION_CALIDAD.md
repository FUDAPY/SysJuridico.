# Etapa 9 — Evaluación de calidad de Techapyrã IA

## Alcance implementado

Se agregó un benchmark automatizado, determinista y sin llamadas a modelos o servicios externos en `tests/unit/t9-quality-evaluation.test.js`. Comprueba la disposición del verificador ante citas exactas, año o artículo incorrectos, artículo parcialmente incorrecto, norma ausente y ausencia de evidencia. También comprueba que la trazabilidad conserve identificador/hash del fragmento y que el estado de vigencia modificado no se pierda, y verifica rutas de clasificación de jurisprudencia y escritos.

La suite existente `tests/unit/t3-4-real-corpus-eval.test.js` ya consulta el acervo local de 215 documentos para medir Hit@3 en cuatro consultas de regresión y el rechazo de una consulta fuera del corpus. Es una medición de recuperación sobre el acervo disponible, no una validación independiente de autenticidad jurídica o vigencia.

## Métricas que sí se pueden afirmar

- Casos deterministas del verificador y del router: se informan como tests pasados/fallidos, no como exactitud de respuestas generadas por un LLM.
- Recuperación del acervo local: cuatro consultas de regresión Hit@3 aprobadas de cuatro (4/4) y un caso negativo rechazado correctamente.
- Latencia local observada: 302–441 ms en corridas de suite completa; varía con la carga/caché y no constituye un SLA.
- Citas: el benchmark prueba coincidencia de número/año/artículo y trazabilidad, no la interpretación sustantiva de la norma.

## No medido / requiere habilitación separada

- Calidad, coherencia, tono y alucinaciones de respuestas reales del LLM: no se invoca FreeLLMAPI/Gemini en estas pruebas.
- Latencia real y consumo de tokens de generación: no medidos en este benchmark.
- Exactitud jurídica contra un conjunto oro independiente, autenticidad oficial y vigencia actual: no certificadas por coincidencias con los archivos del acervo local.
- OCR con documentos judiciales reales: permanece fuera del benchmark y requiere corpus autorizado.

## Ejecución

Validación focalizada ejecutada: T3.4 + T9, 4/4 pruebas aprobadas; benchmark de citas, 6/6 disposiciones esperadas. Validación final incluyendo CSP: `npm test`, 82/82 aprobadas, 0 fallos y 0 omitidas. Para medir solo T9: `node --test tests/unit/t9-quality-evaluation.test.js`.

No se despliega ni se cambia producción; no modifica ni migra datos.
