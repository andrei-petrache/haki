# Haki, pe înțelesul tuturor

[English](README.md)

Haki este o aplicație pentru mâncare și antrenamente, gândită mai ales pentru
telefon, în română și engleză. Pagina aceasta spune ce face azi, cum se
folosește și cum e construită. Situația este cea din **22 decembrie 2026**.

<p>
  <img src="docs/tour/today.png" width="240" alt="Azi: calorii rămase, macronutrienți și mesele zilei">
  <img src="docs/tour/workout.png" width="240" alt="Un antrenament: exerciții, serii, repetări și greutăți">
  <img src="docs/tour/search.png" width="240" alt="Căutarea unui aliment în catalog">
</p>

Toate ecranele: [turul aplicației](docs/tour.md).

## Pe scurt

- **Merge:** jurnalul de mâncare, antrenamentele, programele, săptămâna și
  profilul.
- **Nu e publică.** Rulează doar pe PC-ul lui Andrei, deci nu se poate deschide
  încă de pe telefon sau de altcineva.
- **Are două copii:** **prod**, versiunea aprobată, și **staging**, copia de
  probă, unde ajung întâi noutățile.

## Ce face

Aplicația are cinci ecrane, în bara de jos.

| Ecran | Ce faci acolo |
| --- | --- |
| **Azi** | Vezi câte calorii ți-au rămas, proteinele, carbohidrații și grăsimile. Adaugi ce ai mâncat la mic dejun, prânz, cină sau gustare |
| **Alimente** | Ții alimentele tale: scrise de mână sau luate din catalogul Haki. Pe cele dese le pui la favorite |
| **Antrenamente** | Notezi exerciții, serii, repetări și greutăți |
| **Programe** | Îți pregătești zilele de antrenament dinainte, de exemplu Push/Pull/Legs |
| **Profil** | Ținta de calorii, limba, kg sau livre, parola, descărcarea datelor, ștergerea contului |

**La mâncare**, mai poți:

- să adaugi din câteva atingeri ce ai mâncat recent;
- să copiezi o masă întreagă în altă zi;
- să adaugi doar calorii, fără să alegi un aliment;
- să schimbi gramele sau masa după ce ai salvat;
- să adaugi mese fără internet: se trimit singure când revine semnalul.

**La sală**, aplicația:

- îți arată ce ai făcut data trecută la același exercițiu;
- îți spune când ai un record nou;
- are cronometru de pauză;
- păstrează pe telefon antrenamentul început, dacă închizi pagina;
- la final îți face un rezumat.

**Săptămâna**, deschisă de pe Azi, arată caloriile față de țintă și cât ai lucrat pe fiecare grupă de
mușchi.

## Ce e gata și unde

| Funcție | Prod | Staging |
| --- | --- | --- |
| Tot ce e descris mai sus | Da | Da |
| Alimente în catalog | 247 | 1.194 |
| Exerciții în catalog | 338 | 338 |
| Greutatea corpului, cu grafic și țintă de calorii care se adaptează | Oprită | Da |
| „Am uitat parola” | Oprită | Da, dar fără e-mail: linkul ajunge doar în jurnalul serverului |
| Porții cu nume („o felie”), mese salvate, scanarea codului de bare, obiectiv săptămânal | Nu | Doar partea de server; ecranele lipsesc |
| Înscriere doar cu invitație, confirmarea adresei de e-mail | Oprite | Oprite; ecranele lipsesc |

## Cum o deschizi

Pe PC-ul pe care rulează, într-un terminal Ubuntu:

```bash
# Copia de probă, cea mai bună pentru explorat
kubectl --context kind-haki -n haki-staging port-forward svc/haki-frontend 8082:8080
```

Lasă terminalul deschis și intră în browser la <http://127.0.0.1:8082>.
`Ctrl+C` închide legătura. Pentru prod, înlocuiește `haki-staging` cu `haki` și
`8082:8080` cu `8081:8080`, apoi intră la <http://127.0.0.1:8081>.

La `http://127.0.0.1:8080` răspunde copia pornită cu Docker Compose. Ea arată
versiunea cu care a fost construită ultima dată, care poate fi veche.

## Primul tur, în 10 minute

1. Fă-ți un cont pe staging, cu o adresă inventată și o parolă pe care nu o
   folosești în altă parte.
2. Răspunde la întrebările de început: ținta de calorii și kg sau livre. Primul
   aliment și primul set le poți sări.
3. Pe **Azi**, caută „banană”, scrie 120 de grame și adaug-o.
4. Apasă pe numele ei și schimbă gramele. Uită-te cum se schimbă totalul.
5. La **Antrenamente**, începe unul, alege un exercițiu și notează două serii.
6. La **Programe**, fă un program cu o zi și pornește antrenamentul din el.
7. În **Profil**, schimbă limba, apoi descarcă-ți datele.

Orice ți se pare ciudat sau greu de găsit merită notat. Pentru ecranul de
telefon, apasă `F12` în browser, apoi `Ctrl+Shift+M`.

## Cum e construită

```
telefon → poarta de intrare → ecranele → regulile → baza de date
          Envoy Gateway       React      FastAPI     PostgreSQL
```

- **Ecranele** (`frontend/`) sunt ce vezi în browser.
- **Regulile** (`backend/`) verifică cine ești și ce ai voie, și fac calculele.
- **Baza de date** păstrează conturile, mesele și antrenamentele.
- **Kubernetes** ține pornite toate acestea și le repornește dacă se opresc.

O schimbare ajunge la tine așa: este scrisă separat, trece prin nouă verificări
automate, intră în codul principal, apoi singură pe staging. În prod ajunge
numai după aprobarea lui Andrei.

**Siguranță:** parolele nu se pot citi din baza de date, fiecare cont își vede
doar datele lui, iar baza de date din prod se copiază în fiecare noapte. Copia
stă deocamdată pe același PC; cea din afara lui e pregătită, dar nu e pornită.

**De unde vin datele:** alimentele din USDA și din estimările noastre pentru
mâncăruri românești, marcate ca estimări; exercițiile din free-exercise-db.

## Ce urmează

1. Ecranele care lipsesc: porții, mese salvate, invitații.
2. O probă cu câțiva oameni invitați. Mai are nevoie de o adresă pe internet,
   de e-mail adevărat, de copia de siguranță din afara PC-ului și de texte
   legale aprobate.
3. Mai târziu, mutarea de pe PC în cloud.

Vrei să înțelegi mai bine cum merge? [Proiectul explicat](docs/summary.md) (în
engleză) ia totul pas cu pas.
