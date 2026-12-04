import { Link } from 'react-router-dom';

import { AuthShell } from './AuthUI';
import './terms.css';

export default function Terms() {
  return (
    <div className="wp-terms-page">
      <AuthShell wide>
        <article className="wp-terms">
          <Link to="/signup" className="wp-auth__back">← Volver a crear cuenta</Link>
          <h2 className="wp-auth__heading">Términos y condiciones</h2>
          <p className="wp-auth__subtitle">
            Lee estas condiciones antes de crear una cuenta o usar WorkPalace.
          </p>

          <div className="wp-terms__content">
            <section>
              <h3>1. Qué es WorkPalace</h3>
              <p>
                WorkPalace es una plataforma que conecta a personas que buscan espacios de trabajo
                con propietarios que desean publicarlos. Salvo que se indique expresamente, el
                propietario es quien ofrece y administra cada espacio; WorkPalace facilita la
                publicación, búsqueda y gestión de solicitudes de reserva.
              </p>
            </section>

            <section>
              <h3>2. Cuenta y uso responsable</h3>
              <p>
                Debes proporcionar información veraz y mantenerla actualizada, proteger tus
                credenciales y avisarnos si sospechas que alguien accedió a tu cuenta. Eres
                responsable de la actividad realizada desde ella. No uses WorkPalace para
                actividades ilegales, engañosas, que vulneren derechos de otras personas o que
                interfieran con la plataforma.
              </p>
            </section>

            <section>
              <h3>3. Publicaciones de espacios</h3>
              <p>
                Quien publica un espacio declara que está autorizado para ofrecerlo y se compromete
                a mantener actualizadas su descripción, ubicación, disponibilidad, precio, reglas y
                condiciones de uso. El propietario es responsable de que el espacio corresponda a
                lo publicado y de coordinar con la persona que reserva los detalles necesarios.
              </p>
            </section>

            <section>
              <h3>4. Reservas y pagos</h3>
              <p>
                La disponibilidad y las condiciones de cada reserva dependen del espacio. Antes de
                confirmar, revisa las fechas, horarios, modalidad, precio, tarifas y reglas que se
                muestran en pantalla. Una solicitud no equivale a una reserva confirmada hasta que
                WorkPalace indique su estado. Los métodos de pago disponibles y el total aplicable
                son los que se presentan durante el proceso de reserva.
              </p>
            </section>

            <section>
              <h3>5. Cancelaciones</h3>
              <p>
                Se aplican las condiciones de cancelación que se muestran para la reserva y las
                reglas del espacio. El proceso de reserva informa la posibilidad de cancelar sin
                costo hasta 48 horas antes; comprueba el plazo y las condiciones específicas antes
                de confirmar. Cualquier reembolso, cuando corresponda, se tramitará conforme a esas
                condiciones y al método de pago utilizado.
              </p>
            </section>

            <section>
              <h3>6. Contenido y respeto a terceros</h3>
              <p>
                Solo publiques información y material que tengas derecho a usar. No publiques datos
                personales de terceros sin autorización, contenido falso ni material que infrinja
                derechos de autor o de marca. WorkPalace puede retirar contenido que incumpla estos
                términos o la ley.
              </p>
            </section>

            <section>
              <h3>7. Disponibilidad y cambios</h3>
              <p>
                Trabajamos para mantener la plataforma disponible y segura, pero algunas funciones
                pueden cambiar, interrumpirse o requerir mantenimiento. Podemos actualizar estos
                términos cuando cambien el servicio o las obligaciones aplicables. La versión
                vigente estará disponible en esta página.
              </p>
            </section>

            <section>
              <h3>8. Contacto y derechos aplicables</h3>
              <p>
                Si tienes preguntas sobre estos términos, contáctanos mediante los canales de
                contacto publicados en WorkPalace. Estos términos se aplican sin limitar los
                derechos que te reconozcan las normas obligatorias correspondientes.
              </p>
            </section>
          </div>
          <p className="wp-terms__notice">
            Al marcar la casilla de aceptación durante el registro, confirmas que leíste y aceptas
            estos términos.
          </p>
        </article>
      </AuthShell>
    </div>
  );
}
