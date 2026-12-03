// RF-09: datos de la propia cuenta y modo claro/oscuro. Módulo de referencia para los demás.
import { useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { Badge, Button, Card, Field, Modal, PageHeader, toast } from '../../components/ui.jsx';
import { ChangePassword } from '../../layout/Auth.jsx';

function Account() {
  const { me, setTheme, refresh } = useAuth();
  const [edit, setEdit] = useState(false);
  return <>
    <PageHeader title="Mi cuenta" subtitle="Tus datos y preferencias" />
    <div className="grid grid-2">
      <Card title="Datos" icon="user" actions={<Button size="sm" icon="edit" onClick={() => setEdit(true)}>Editar</Button>}>
        <dl className="kv">
          <dt>Nombre</dt><dd>{me.full_name}</dd>
          <dt>Correo (acceso)</dt><dd>{me.email}</dd>
          <dt>Teléfono</dt><dd>{me.phone || '—'}</dd>
          <dt>Organización</dt><dd>{me.org_name}</dd>
          <dt>Roles</dt><dd className="row">{me.roles.map(r => <Badge key={r.id} tone="ok">{r.name}</Badge>)}</dd>
          <dt>Información protegida</dt><dd>Nivel {me.phi}</dd>
        </dl>
      </Card>
      <Card title="Apariencia" icon="sun">
        <div className="row" role="radiogroup" aria-label="Tema">
          {[['light', 'Claro'], ['dark', 'Oscuro']].map(([v, l]) =>
            <label key={v} className="check"><input type="radio" name="theme" checked={me.theme === v} onChange={() => setTheme(v)} />{l}</label>)}
        </div>
      </Card>
      <Card><ChangePassword /></Card>
    </div>
    <Modal open={edit} title="Editar mis datos" onClose={() => setEdit(false)}
      onSubmit={async d => { await api.put('/api/me', d); toast('Datos actualizados'); await refresh(); }}>
      <div className="form-grid">
        <Field label="Nombre completo" name="full_name" required defaultValue={me.full_name} />
        <Field label="Teléfono" name="phone" defaultValue={me.phone || ''} />
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>Tu correo de acceso y tus roles los cambia la persona que administra las cuentas.</p>
    </Modal>
  </>;
}

export const routes = [{ path: '/account', element: <Account /> }];
