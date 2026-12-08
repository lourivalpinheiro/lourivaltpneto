import { FormLogin } from "./formularios";
import { Moldura } from "./moldura";

export default function PaginaLogin() {
  return (
    <Moldura titulo="Painel de conteúdo" descricao="Entre para revisar e aprovar as postagens.">
      <FormLogin />
    </Moldura>
  );
}
