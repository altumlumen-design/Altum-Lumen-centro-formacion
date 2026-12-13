import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'precargas-aula-pages',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        // GitHub Pages sirve los módulos originales. Vite ya precarga sus propios paquetes.
        return html.replace(/^[ \t]*<link rel="modulepreload" data-pages-preload href="[^"]+">\r?\n/gm, '');
      }
    }
  }, {
    name: 'recursos-publicos',
    writeBundle({ dir }) {
      // Los scripts clásicos conservan su orden de ejecución en la página.
      for (const file of ['portal-cf-2026.js', 'aula-config.js', 'sira-bridge.js', 'aula-course-ux.css']) {
        cpSync(resolve(import.meta.dirname, file), resolve(dir, file));
      }
      for (const folder of ['normativa', 'tarifario']) {
        cpSync(
          resolve(import.meta.dirname, 'documentos', folder),
          resolve(dir, 'documentos', folder),
          { recursive: true }
        );
      }
    }
  }],
  build: {
    rollupOptions: {
      input: {
        portal: resolve(import.meta.dirname, 'index.html'),
        ofertaAcademica: resolve(import.meta.dirname, 'oferta-academica.html'),
        docentes: resolve(import.meta.dirname, 'docentes.html'),
        convenios: resolve(import.meta.dirname, 'convenios.html'),
        publicaciones: resolve(import.meta.dirname, 'publicaciones.html'),
        institucion: resolve(import.meta.dirname, 'institucion.html'),
        normativa: resolve(import.meta.dirname, 'normativa.html'),
        tarifario: resolve(import.meta.dirname, 'tarifario.html'),
        mesaPartes: resolve(import.meta.dirname, 'mesa-de-partes.html'),
        consultarExpediente: resolve(import.meta.dirname, 'consultar-expediente.html'),
        libroReclamaciones: resolve(import.meta.dirname, 'libro-de-reclamaciones.html'),
        privacidad: resolve(import.meta.dirname, 'privacidad.html'),
        siraAcceso: resolve(import.meta.dirname, 'sira-acceso.html'),
        aula: resolve(import.meta.dirname, 'aula-virtual.html'),
        aulaCurso: resolve(import.meta.dirname, 'curso.html'),
        verificacion: resolve(import.meta.dirname, 'verificacion.html'),
        directorioExpertos: resolve(import.meta.dirname, 'directorio-expertos.html'),
        conferenciaSeguridadTerritorial: resolve(import.meta.dirname, 'conferencia-seguridad-ciudadana-control-territorial.html'),
        conferenciaSerenazgoPnp: resolve(import.meta.dirname, 'conferencia-serenazgo-pnp.html'),
        cursoGestionPublica: resolve(import.meta.dirname, 'curso-gestion-publica-municipal.html'),
        cursoGestionRiesgo: resolve(import.meta.dirname, 'curso-gestion-riesgo-desastres.html'),
        cursoInversionPublica: resolve(import.meta.dirname, 'curso-inversion-publica-gestion-proyectos.html'),
        dineds: resolve(import.meta.dirname, 'dineds.html'),
        dinegep: resolve(import.meta.dirname, 'dinegep.html'),
        dinegrd: resolve(import.meta.dirname, 'dinegrd.html'),
        dineip: resolve(import.meta.dirname, 'dineip.html'),
        dinesap: resolve(import.meta.dirname, 'dinesap.html'),
        dinesc: resolve(import.meta.dirname, 'dinesc.html'),
        iaDerechoPrimera: resolve(import.meta.dirname, 'ia-derecho-1ra-edicion.html'),
        iaDerechoSegunda: resolve(import.meta.dirname, 'ia-derecho-2da-edicion.html'),
        iaDerechoTercera: resolve(import.meta.dirname, 'ia-derecho-3ra-edicion.html'),
        iaDerechoCuarta: resolve(import.meta.dirname, 'ia-derecho-4ta-edicion.html'),
        formulacionInversionesIa: resolve(import.meta.dirname, 'formulacion-inversiones-publicas-ia.html'),
        serenazgoMunicipal: resolve(import.meta.dirname, 'gestion-servicio-serenazgo-municipal.html'),
        paeSeguridad: resolve(import.meta.dirname, 'pae-gerencia-seguridad-criminologia.html'),
        diplomadoOrdenInterno: resolve(import.meta.dirname, 'diplomado-orden-interno-seguridad-ciudadana.html'),
        diplomadoDireccionSeguridad: resolve(import.meta.dirname, 'diplomado-direccion-gestion-seguridad-ciudadana.html'),
        diplomadoInterculturalidad: resolve(import.meta.dirname, 'diplomado-interculturalidad-convivencia-desarrollo-social.html'),
        proyectosInversionIa: resolve(import.meta.dirname, 'proyectos-inversion-publica-ia.html')
      }
    }
  }
});
