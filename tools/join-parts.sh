#!/usr/bin/env bash
# join-parts.sh — يجمع أجزاء كل حلقة في ملف واحد (macOS / Linux)
# الاستخدام: ضع هذا الملف داخل مجلد الأجزاء ثم شغّله:  bash join-parts.sh
# الأسماء المتوقعة: S01E01 - part 1 of 7 [720p].mp4
# لا يحذف هذا الملف الأجزاء الأصلية، ولا يعيد بناء ملف موجود بالفعل.

cd "$(dirname "$0")" || exit 1
shopt -s nullglob
found_any=0

for one in *" - part 1 of "*; do
  name=${one%.*}                 # الاسم بدون الامتداد
  ext=${one##*.}                 # الامتداد
  base=${name%% - part 1 of *}   # اسم الحلقة قبل " - part"
  rest=${name#* - part 1 of }    # "7 [720p]" أو "7"
  total=${rest%% *}              # عدد الأجزاء

  # الذيل هو الجودة مثل " [720p]"، ويكون فارغًا لو الاسم ما فيهاش
  if [ "$rest" = "$total" ]; then tail=""; else tail=" ${rest#* }"; fi

  case "$total" in ''|*[!0-9]*) echo "تخطّيت (عدد أجزاء غير واضح): $one"; continue;; esac
  [ "$total" -lt 2 ] && continue
  found_any=1

  out="${base} - joined${tail}.${ext}"
  if [ -f "$out" ]; then
    echo "موجود بالفعل: $out"
    continue
  fi

  # نتأكد إن كل الأجزاء موجودة قبل ما نبدأ
  files=()
  missing=""
  i=1
  while [ "$i" -le "$total" ]; do
    f="${base} - part ${i} of ${total}${tail}.${ext}"
    if [ -f "$f" ]; then files+=("$f"); else missing="$missing $i"; fi
    i=$((i + 1))
  done
  if [ -n "$missing" ]; then
    echo "تخطّيت ${base}: أجزاء ناقصة ($missing )"
    continue
  fi

  # ffmpeg يدمج بدون إعادة ترميز، وأفضل من الدمج البايتي
  if command -v ffmpeg >/dev/null 2>&1; then
    # ffmpeg يقرأ المسارات نسبةً لمكان قائمة الدمج، فلازم مسارات كاملة
    list=$(mktemp)
    for f in "${files[@]}"; do
      esc_f=${f//\'/\'\\\'\'}
      printf "file '%s/%s'\n" "$PWD" "$esc_f" >>"$list"
    done
    if ffmpeg -hide_banner -loglevel error -f concat -safe 0 -i "$list" -c copy "$out"; then
      echo "تم: $out (${total} أجزاء)" 
    else
      echo "فشل دمج ${base}. جرّب تشغيل الأجزاء يدويًا."
      rm -f "$out"
    fi
    rm -f "$list"
  else
    # بدون ffmpeg: دمج بايتي، وينجح فقط مع الأجزاء المقسومة بايتًا
    cat "${files[@]}" >"$out"
    echo "تم: $out (${total} أجزاء، دمج بايتي — نزّل ffmpeg لنتيجة أضمن)" 
  fi
done

[ "$found_any" -eq 0 ] && echo "لا توجد ملفات أجزاء في هذا المجلد."
exit 0
