(
# COLAR na fomito-banco. VOLTA: leva o banco do restaurante do Oracle para o Neon e confere tabela por tabela.
# Antes: sudo fomito-restaurante parar NOME, na fomito-sistema. Depois: apagar MUDOU_PARA no Render.
# Guarda antes uma copia do que esta no Neon. Troca tudo de uma vez: se falhar no meio, o Neon fica como estava.
N=@@NOME@@ LOJA='@@LOJA@@'
B=/usr/lib/postgresql/18/bin; D=fomito_$N; T=$(mktemp); trap 'rm -f "$T"' EXIT; cd /
adm() { sudo -u postgres $B/psql -XAtq -v ON_ERROR_STOP=1 "$@"; }
fim() { echo; echo "$*"; exit; }
[[ $(hostname) =~ ^(fomito|neorq)-banco$ ]] || fim 'ESTA NAO E A MAQUINA DO BANCO (fomito-banco). Nada foi mexido.'
[ "$(adm -c "select shobj_description(oid,'pg_database') from pg_database where datname='$D'")" = valendo ] || fim 'O BANCO DO ORACLE NAO ESTA VALENDO. Nada foi mexido.'
[ "$(adm -c "select count(*) from pg_stat_activity where datname='$D'")" = 0 ] || fim "O SISTEMA AINDA ESTA USANDO O BANCO. Na fomito-sistema: sudo fomito-restaurante parar $N"
U=; until [[ $U =~ ^postgres(ql)?://[^[:space:]]+@[^[:space:]]+/[^[:space:]]+$ ]]; do read -rsp "Cole o DATABASE_URL do Render e de Enter: " U; U=${U//[[:space:]]/}; echo " chegaram ${#U} letras"; done
U=${U/-pooler./.}
NOME=$($B/psql -XAtq "$U" -c "select config->'marca'->>'nome' from loja where id=1") || fim 'NAO ENTROU NO BANCO DO RESTAURANTE. Nada foi mexido.'
[[ $NOME == *"$LOJA"* ]] || fim "ESTE BANCO E DE: $NOME. Nada foi mexido."
echo "Restaurante: $NOME. Guardando o que esta no Neon e levando os dados..."
G=/var/lib/postgresql/neon_${N}_$(TZ=America/Sao_Paulo date +%d%m_%Hh%M).dump
$B/pg_dump -Fc -t 'public.*' -f "$T" "$U" && sudo -u postgres tee "$G" < "$T" > /dev/null && sudo -u postgres chmod 600 "$G" && [ "$(sudo -u postgres stat -c %s "$G")" = "$(stat -c %s "$T")" ] || fim 'NAO CONSEGUI GUARDAR O NEON. Nada foi mexido.'
sudo -u postgres $B/pg_dump -Fc -t 'public.*' $D > "$T" || fim 'A COPIA FALHOU. Nada foi mexido.'
# Os aparelhos das notificacoes sao de cada endereco: ficam os que ja estavam no Neon
{ echo 'create temp table aparelhos as table public.push_inscricoes;'
  $B/pg_restore -f - --clean --if-exists --no-owner --no-acl "$T"
  echo 'truncate public.push_inscricoes; insert into public.push_inscricoes select a.* from aparelhos a where a.usuario_id is null or exists (select 1 from public.usuarios u where u.id = a.usuario_id);'
} | $B/psql -Xq -1 -v ON_ERROR_STOP=1 "$U" > /dev/null || fim 'A COPIA FALHOU. O Neon continua como estava.'
Q="set timezone='UTC'; set datestyle='ISO'; set extra_float_digits=1; set bytea_output='hex';
select format('select %L, count(*), md5(coalesce(string_agg(h, '''' order by h collate \"C\"), '''')) from (select md5(t::text) h from public.%I t) x', relname, relname) from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname <> 'push_inscricoes' order by relname collate \"C\" \\gexec
select 'sequencia '||sequencename, last_value from pg_sequences where schemaname='public' order by sequencename collate \"C\";
select 'indices e regras', (select count(*) from pg_indexes where schemaname='public'), (select count(*) from pg_constraint where connamespace='public'::regnamespace and contype<>'n');"
O=$(adm -d $D <<< "$Q"); C=$($B/psql -XAtq -v ON_ERROR_STOP=1 "$U" <<< "$Q")
grep -E '^(clientes|pedidos|comandas|caixa_movimentos|imagens|usuarios)\|' <<< "$C" | cut -d'|' -f1,2 | tr '|' ':'
[ -n "$O" ] && [ "$O" = "$C" ] || { diff <(echo "$O") <(echo "$C") | cut -c1-80; fim 'FICOU DIFERENTE. Me mande esta tela.'; }
adm -c "comment on database $D is 'ensaio'"
fim 'VOLTOU: O NEON ESTA IGUAL AO ORACLE. Agora apague MUDOU_PARA no Render.'
)
