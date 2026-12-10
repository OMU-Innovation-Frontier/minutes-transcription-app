export type MeetingMaterial = { file: File } | { url: string };

export function initializeMeetingMaterials(section: HTMLElement): () => readonly MeetingMaterial[] {
  const dropZone = section.querySelector<HTMLElement>('#meeting-file-drop')!;
  const picker = section.querySelector<HTMLButtonElement>('#meeting-file-picker')!;
  const files = section.querySelector<HTMLInputElement>('#meeting-files')!;
  const urlForm = section.querySelector<HTMLFormElement>('#meeting-url-form')!;
  const url = section.querySelector<HTMLInputElement>('#meeting-url')!;
  const status = section.querySelector<HTMLElement>('#meeting-material-status')!;
  const list = section.querySelector<HTMLUListElement>('#meeting-material-list')!;
  const materials: MeetingMaterial[] = [];

  function add(material: MeetingMaterial): void {
    materials.push(material);
    const label = 'file' in material ? material.file.name : material.url;
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = label;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button material-remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', label + 'を取り消す');
    remove.addEventListener('click', () => {
      const adjacent = item.nextElementSibling ?? item.previousElementSibling;
      materials.splice(materials.indexOf(material), 1);
      item.remove();
      list.hidden = materials.length === 0;
      status.textContent = '資料の追加を取り消しました。';
      (adjacent?.querySelector('button') ?? ('file' in material ? picker : url)).focus();
    });
    item.append(name, remove);
    list.append(item);
    list.hidden = false;
  }

  function addFiles(selected: FileList): void {
    if (!selected.length) return;
    const accepted = Array.from(selected).filter(file => /\.(pdf|docx?)$/i.test(file.name));
    for (const file of accepted) add({ file });
    status.textContent = accepted.length === selected.length
      ? `${accepted.length}件のファイルを追加しました。`
      : `${accepted.length}件追加しました。追加できる形式はPDF・Wordです。`;
  }

  picker.addEventListener('click', () => files.click());
  files.addEventListener('change', () => {
    if (files.files) addFiles(files.files);
    files.value = '';
  });
  dropZone.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dropZone.classList.add('is-dragging');
  });
  dropZone.addEventListener('dragleave', event => {
    if (event.relatedTarget instanceof Node && dropZone.contains(event.relatedTarget)) return;
    dropZone.classList.remove('is-dragging');
  });
  dropZone.addEventListener('drop', event => {
    event.preventDefault();
    dropZone.classList.remove('is-dragging');
    if (event.dataTransfer) addFiles(event.dataTransfer.files);
  });
  url.addEventListener('input', () => url.setCustomValidity(''));
  urlForm.addEventListener('submit', event => {
    event.preventDefault();
    const parsed = URL.parse(url.value.trim());
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
      url.setCustomValidity('https:// または http:// で始まるURLを入力してください。');
      url.reportValidity();
      return;
    }
    add({ url: url.value.trim() });
    url.value = '';
    status.textContent = 'URLを追加しました。';
    url.focus();
  });
  return () => materials.slice();
}
