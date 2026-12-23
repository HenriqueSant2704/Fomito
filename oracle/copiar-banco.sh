(
# COLAR na fomito-banco. Copia o banco de um restaurante do Neon para o Oracle e confere tabela por tabela.
# No Neon ele so le. MODO=ensaio: sem a sessao do WhatsApp. MODO=valer: tudo, com o sistema antigo ja desligado.
MODO=@@MODO@@ N=@@NOME@@ LOJA='@@LOJA@@' ANTIGO='@@ANTIGO@@'
B=/usr/lib/postgresql/18/bin; D=fomito_$N; T=$(mktemp); trap 'rm -f "$T"' EXIT; cd /
[ $MODO = valer ] && SELO=valendo || SELO=ensaio
adm() { sudo -u postgres $B/psql -XAtq -v ON_ERROR_STOP=1 "$@"; }
fim() { echo; echo "$*"; exit; }
[[ $(hostname) =~ ^(fomito|neorq)-banco$ ]] || fim 'ESTA NAO E A MAQUINA DO BANCO (fomito-banco ou neorq-banco). Nada foi mexido.'
[ "$(adm -c "select shobj_description(oid,'pg_database') from pg_database where datname='$D'")" != valendo ] || fim 'ESTE BANCO JA ESTA VALENDO NO ORACLE. Nada foi mexido.'
[ "$(adm -c "select count(*) from pg_stat_activity where datname='$D'")" = 0 ] || fim "O SISTEMA AINDA ESTA USANDO O BANCO. Na fomito-sistema: sudo fomito-restaurante parar $N"
if [ $MODO = valer ]; then
  R=$(curl -s -m 60 -o /dev/null -w '%{redirect_url}' "$ANTIGO/painel/")
  case $R in ''|"$ANTIGO"*) fim "O ENDERECO ANTIGO AINDA NAO LEVA AO NOVO. Nada foi mexido." ;; esac
  echo "O endereco antigo ja leva para $R. Espero 1 minuto para o sistema antigo desligar..."; sleep 60
fi
V=; if [ $MODO = ensaio ]; then # a linha tem tamanho certo: cortada, a senha do banco ficaria errada sem avisar
  until [[ $V =~ ^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$ ]]; do [ -z "$V" ] || echo 'Veio cortada ou errada. Copie a linha inteira.'; read -rp "Cole a linha SCRAM-SHA-256 e de Enter: " V; V=${V//[[:space:]]/}; done
fi
U=; until [[ $U =~ ^postgres(ql)?://[^[:space:]]+@[^[:space:]]+/[^[:space:]]+$ ]]; do read -rsp "Cole o DATABASE_URL do Render e de Enter: " U; U=${U//[[:space:]]/}; echo " chegaram ${#U} letras"; done
U=${U/-pooler./.}
NOME=$($B/psql -XAtq "$U" -c "select config->'marca'->>'nome' from loja where id=1") || fim 'NAO ENTROU NO BANCO DO RESTAURANTE. Nada foi mexido.'
[[ $NOME == *"$LOJA"* ]] || fim "ESTE BANCO E DE: $NOME. Nada foi mexido."
echo "Restaurante: $NOME. Copiando..."
FORA=(--exclude-table-data=public.push_inscricoes); PULA="'push_inscricoes'"
[ $MODO = valer ] || { FORA+=(--exclude-table-data=public.wa_auth); PULA="$PULA,'wa_auth'"; }
[ "$(adm -c "select 1 from pg_roles where rolname='$D'")" ] || adm -c "create role $D login" || exit
[ -z "$V" ] || adm -c "alter role $D password '$V'" || exit
L=$($B/psql -XAtq "$U" -c "select datcollate from pg_database where datname=current_database()")
[[ $L =~ ^[A-Za-z0-9._-]+$ ]] || exit
$B/pg_dump -Fc -t 'public.*' "${FORA[@]}" -f "$T" "$U" || fim 'A COPIA FALHOU. Nada foi mexido.'
adm -c "drop database if exists ${D}_novo" -c "create database ${D}_novo owner $D template template0 encoding 'UTF8' lc_collate '$L' lc_ctype '$L'" -c "alter database ${D}_novo set timezone='UTC'" 2> /dev/null &&
  sudo -u postgres $B/pg_restore --exit-on-error --single-transaction --no-owner --no-acl --role=$D -d ${D}_novo < "$T" || fim 'A COPIA FALHOU. O banco de antes continua.'
Q="set timezone='UTC'; set datestyle='ISO'; set extra_float_digits=1; set bytea_output='hex';
select format('select %L, count(*), md5(coalesce(string_agg(h, '''' order by h collate \"C\"), '''')) from (select md5(t::text) h from public.%I t) x', relname, relname) from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname not in ($PULA) order by relname collate \"C\" \\gexec
select 'sequencia '||sequencename, last_value from pg_sequences where schemaname='public' order by sequencename collate \"C\";
select 'indices e regras', (select count(*) from pg_indexes where schemaname='public'), (select count(*) from pg_constraint where connamespace='public'::regnamespace and contype<>'n');"
O=$($B/psql -XAtq -v ON_ERROR_STOP=1 "$U" <<< "$Q"); C=$(adm -d ${D}_novo <<< "$Q")
grep -E '^(clientes|pedidos|comandas|caixa_movimentos|imagens|usuarios)\|' <<< "$C" | cut -d'|' -f1,2 | tr '|' ':'
[ -n "$O" ] && [ "$O" = "$C" ] || { diff <(echo "$O") <(echo "$C") | cut -c1-80; fim 'FICOU DIFERENTE. O banco de antes continua.'; }
adm -c "drop database if exists $D" -c "alter database ${D}_novo rename to $D" -c "comment on database $D is '$SELO'" -c "revoke connect on database $D from public" 2> /dev/null || fim 'NAO TROCOU. Me mande esta tela.'
fim "BANCO COPIADO, IGUAL AO DO NEON ($(grep -vc '^sequencia\|^indices' <<< "$C") tabelas, $MODO)"
)
