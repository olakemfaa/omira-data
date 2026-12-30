// Schools people can choose when a form asks where they graduated: universities, polytechnics and colleges of education in Nigeria.
// Universities: National Universities Commission lists (nuc.edu.ng). Polytechnics and colleges: Wikipedia lists. Read on 2026-12-30. Anything that is not here can be typed.
// One on each line: the name, then what people call it for short, then other words it should be found by.
const LIST = `
Abubakar Tafawa Balewa University|ATBU|Bauchi
Adeyemi Federal University of Education|AFUED|Adeyemi College of Education Ondo ACEONDO
Admiralty University of Nigeria|ADUN|Ibusa
African Aviation and Aerospace University|AAAU|Abuja
Ahmadu Bello University|ABU|ABU Zaria
Air Force Institute of Technology|AFIT|Kaduna
Alex Ekwueme Federal University, Ndufu-Alike|AE-FUNAI|FUNAI Ebonyi Ikwo
Alvan Ikoku Federal University of Education|AIFUE|Alvan Ikoku College of Education Owerri
Armed Forces College of Medicine, Yaba||Lagos
Bayero University, Kano|BUK|
David Nweze Umahi Federal University of Medical Sciences|DUFUHS|Uburu Ebonyi
Federal University of Agriculture, Abeokuta|FUNAAB|UNAAB
Federal University of Agriculture, Bassambiri||Bayelsa
Federal University of Agriculture, Mubi|FUAMB|
Federal University of Agriculture, Zuru|FUAZ|Kebbi
Federal University of Agriculture and Developmental Studies, Iragbiji||Osun
Federal University of Agriculture and Technology, Obio-Akpa||Akwa Ibom
Federal University of Agriculture and Technology, Okeho||Oyo
Federal University of Allied Health Sciences, Enugu|FUAHSE|
Federal University of Applied Sciences, Kachia|FUASK|Kaduna
Federal University, Birnin Kebbi|FUBK|
Federal University, Dutse|FUD|Jigawa
Federal University, Dutsin-Ma|FUDMA|FUDM Katsina
Federal University of Education, Kontagora||Niger
Federal University of Education, Pankshin|FUEP|Plateau
Federal University of Education, Zaria|FUEZ|Kaduna
Federal University of Environment and Technology, Tai Town||Ogoni Rivers
Federal University, Gashua|FUGASHUA|Yobe
Federal University, Gusau|FUGUS|Zamfara
Federal University of Health Sciences, Azare|FUHSA|Bauchi
Federal University of Health Sciences, Ila-Orangun||Osun
Federal University of Health Sciences, Katsina||
Federal University of Health Sciences, Kwale||Delta
Federal University of Health Sciences, Otukpo|FUHSO|Benue
Federal University of Health Sciences and Technology, Tsafe||Zamfara
Federal University, Kashere|FUK|FUKashere Gombe
Federal University of Lafia|FULAFIA|Nasarawa
Federal University, Lokoja|FUL|FULOKOJA Kogi
Federal University of Medicine and Medical Sciences, Abeokuta||
Federal University, Otuoke|FUO|FUOTUOKE Bayelsa
Federal University, Oye-Ekiti|FUOYE|
Federal University of Petroleum Resources, Effurun|FUPRE|Warri Delta
Federal University of Science and Technology, Epe||Lagos
Federal University of Science and Technology, Kabo||Kano
Federal University of Technology, Akure|FUTA|
Federal University of Technology, Babura|FUTB|Jigawa
Federal University of Technology, Ikot Abasi|FUTIA|Akwa Ibom
Federal University of Technology, Ilaro||Federal Polytechnic Ilaro
Federal University of Technology, Minna|FUTMINNA|FUTMIN FUT Minna Niger
Federal University of Technology, Owerri|FUTO|
Federal University of Technology and Environmental Studies, Iyin-Ekiti||
Federal University of Transportation, Daura|FUTD|Katsina
Federal University, Wukari|FUWUKARI|FUW Taraba
Joseph Sarwuan Tarka University, Makurdi|JOSTUM|Federal University of Agriculture Makurdi FUAM Benue
Michael Okpara University of Agriculture, Umudike|MOUAU|Abia
Modibbo Adama University, Yola|MAU|MAUTECH FUTY Adamawa
National Open University of Nigeria|NOUN|
National University of Science and Technology, Abuja||
Nigeria Maritime University, Okerenkoko|NMU|Nigerian Delta Warri
Nigeria Police Academy, Wudil|POLAC|NPA Kano
Nigerian Army University, Biu|NAUB|Borno
Nigerian Defence Academy|NDA|Kaduna
Nnamdi Azikiwe University|UNIZIK|NAU Awka
Obafemi Awolowo University|OAU|OAU Ife Ile-Ife UNIFE
Tai Solarin Federal University of Education|TASFUED|TASUED Tai Solarin University Ijebu-Ode
University of Abuja|UNIABUJA|Yakubu Gowon University Gwagwalada
University of Benin|UNIBEN|
University of Calabar|UNICAL|
University of Ibadan|UI|
University of Ilorin|UNILORIN|
University of Jos|UNIJOS|
University of Lagos|UNILAG|Akoka
University of Maiduguri|UNIMAID|
University of Maritime Studies, Oron||Maritime Academy of Nigeria Akwa Ibom
University of Nigeria, Nsukka|UNN|UNEC Enugu Campus
University of Port Harcourt|UNIPORT|
University of Uyo|UNIUYO|
Usmanu Danfodiyo University, Sokoto|UDUS|UDUSOK
Yusuf Maitama Sule Federal University of Education, Kano|YMSFUEK|Federal College of Education Kano
Abdulkadir Kure University, Minna|AKUM|Niger
Abdulsalami Abubakar University of Agriculture and Climate Action, Mokwa||Niger
Abia State University|ABSU|Uturu
Abiola Ajimobi Technical University|TECH-U|First Technical University Ibadan
Adamawa State University|ADSU|Mubi
Adekunle Ajasin University|AAUA|Akungba
Akwa Ibom State University|AKSU|AKUTECH
Aliko Dangote University of Science and Technology, Wudil|ADUSTECH|KUST Kano University of Science and Technology
Ambrose Alli University|AAU|Ekpoma
Bamidele Olumilua University of Education, Science and Technology|BOUESTI|Ikere-Ekiti College of Education
Bauchi State University|BASUG|Gadau Sa'adu Zungur University
Bayelsa Medical University|BMU|
Benue State University|BSU|Rev Fr Moses Orshio Adasu University Makurdi
Benue State University of Agriculture, Science and Technology, Ihugh||
Borno State University|BOSU|Kashim Ibrahim University Maiduguri
Chukwuemeka Odumegwu Ojukwu University|COOU|Anambra State University ANSU Uli
Confluence University of Science and Technology, Osara|CUSTECH|Kogi
Cross River University of Education and Entrepreneurship, Akamkpa||
Delta State University, Abraka|DELSU|
Delta State University of Science and Technology, Ozoro|DSUST|Delta State Polytechnic Ozoro DSPZ
Dennis Osadebay University, Asaba|DOU|
Ebonyi State University|EBSU|Abakaliki
Ebonyi State University of ICT, Science and Technology, Oferekpe||
Edo State University, Uzairue|EDSU|Iyamho Auchi
Ekiti State University|EKSU|UNAD Ado-Ekiti
Emmanuel Alayande University of Education, Oyo|EAUED|Emmanuel Alayande College of Education
Enugu State University of Science and Technology|ESUT|
Gombe State University|GSU|
Gombe State University of Science and Technology|GSUST|Kumo
Ibrahim Badamasi Babangida University, Lapai|IBBUL|IBBU Niger
Ignatius Ajuru University of Education|IAUE|Rivers State University of Education Port Harcourt Rumuolumeni
Imo State University|IMSU|Owerri
Jigawa State University of Medical and Allied Health Sciences, Majia||
Kaduna State University|KASU|
Kebbi State University of Science and Technology, Aliero|KSUSTA|
Kingsley Ozumba Mbadiwe University|KOMU|Ideato Ogboko Imo
Kogi State University, Kabba|KSUK|
Kwara State University, Malete|KWASU|Ilorin
Kwara State University of Education, Ilorin||Kwara State College of Education
Ladoke Akintola University of Technology|LAUTECH|Ogbomoso
Lagos State University|LASU|Ojo
Lagos State University of Education|LASUED|AOCOED Adeniran Ogunsanya College of Education MOCPED Ijanikin
Lagos State University of Science and Technology|LASUSTECH|LASUST LASPOTECH Lagos State Polytechnic Ikorodu
Moshood Abiola University of Science and Technology, Abeokuta|MAUSTECH|
Nasarawa State University, Keffi|NSUK|
Niger Delta University|NDU|Amassoma Wilberforce Island Bayelsa
Northwest University, Kano|NWU|Yusuf Maitama Sule University YUMSUK
Olabisi Onabanjo University|OOU|Ago-Iwoye OSU Ogun State University
Olusegun Agagu University of Science and Technology|OAUSTECH|OSUSTECH Ondo State University of Science and Technology Okitipupa
Osun State University|UNIOSUN|Osogbo
Plateau State University, Bokkos|PLASU|
Prince Abubakar Audu University|PAAU|Kogi State University KSU Anyigba
Rivers State University|RSU|RSUST Rivers State University of Science and Technology UST Port Harcourt
Shehu Shagari University of Education, Sokoto|SSUOE|Shehu Shagari College of Education
Sokoto State University|SSU|
State University of Medical and Applied Sciences, Igbo-Eno|SUMAS|Enugu
Sule Lamido University|SLU|Kafin Hausa Jigawa
Taraba State University|TSU|Jalingo
Taraba State University of Tropical Agriculture, Gembu||Science Technology and Climate Action
Umaru Musa Yar'adua University|UMYU|Katsina Yaradua
University of Aeronautics and Aerospace Engineering, Ezza||Ebonyi
University of Africa, Toru-Orua|UAT|Bayelsa
University of Agriculture and Environmental Sciences, Umuagwo|UAES|Imo State Polytechnic
University of Cross River State|UNICROSS|CRUTECH Cross River University of Technology Calabar
University of Delta, Agbor|UNIDEL|College of Education Agbor
University of Ilesa|UNILESA|Osun State College of Education Ilesa
University of Innovation, Science and Technology, Omuma||Imo
University of Medical Sciences, Ondo|UNIMED|
Yobe State University|YSU|Damaturu
Zamfara State University|ZAMSUT|Talata Mafara
Abdulfattah Durojaiye University, Abeokuta||
Abdulrasaq Abubakar Toyin University, Ganmo||Ilorin
ACE Open University, Ibadan||
Achievers University, Owo|AUO|
Adeche Momoh University, Igarra||Edo
Adeleke University, Ede|AUE|
Adin Open University, Ubulu-Unor||Delta
Adorable University of Nigeria, Abuja||
Afe Babalola University|ABUAD|Ado-Ekiti
African University of Economics, Abuja||
African University of Science and Technology, Abuja|AUST|
Agga University, Yola||
Ahman Pategi University|APU|Kwara
Ajayi Crowther University|ACU|Oyo
Al-Ansar University, Maiduguri|AUM|
Al-Bayan University, Ankpa||Kogi
Al-Hikmah University, Ilorin|AHU|
Al-Istiqama University, Sumaila||Kano
Al-Muhibbah Open University, Abuja||
Al-Qalam University, Katsina|AUK|
Aletheia University, Ago-Iwoye||
Alolade Oyinlola University, Okuku||Osun
Amadeus University, Amizi||Abia
American Imperial University of Nigeria, Wasimi||Oyo
American Open University, Abeokuta||
American University of Nigeria, Yola|AUN|
Aminu Dabo University of Health Sciences, Kano||
Anan University, Kwall||Plateau
Anchor University, Ayobo|AUL|Lagos Deeper Life
Arthur Jarvis University|AJU|Akpabuyo Cross River
Atiba University, Oyo||
Augustine University, Ilara-Epe|AUI|Lagos
Ave Maria University, Piyanko||Nasarawa
Azione Verde University, Amaigbo||Imo
Azman University, Kano||
Baba Ahmed University, Kano||
Babcock University|BABCOCK|BU Ilishan-Remo
Baze University, Abuja|BAZE|
Bells University of Technology, Ota|BELLSTECH|BUT
Benson Idahosa University|BIU|Benin City
Bingham University, Karu|BHU|
Bloomwoods Open University, Ibeju-Lekki||
Bowen University, Iwo|BOWEN|BU
Bridget University, Mbaise||Imo
British Canadian University, Obufu||Cross River
Caleb University, Lagos|CALEB|Imota
Canaanland University, Ezinihitte-Mbaise||Imo
Canadian University of Nigeria, Abuja||
Capital City University, Kano||
Caritas University, Enugu||Amorji-Nike
Chrisland University, Abeokuta||
Christopher University, Mowe||
City University, Abuja||
Claretian University of Nigeria, Nekede||Imo
Clifford University, Owerrinta||Abia
Coal City University, Enugu|CCU|
College of Petroleum and Energy Studies, Kaduna|CPESK|
Cosmopolitan University, Abuja||
Covenant University, Ota|CU|Canaanland
Crawford University, Igbesa||
Crescent University, Abeokuta||
Crestfield University, Erin-Osun||
David Maduemezia University, Asaba||
Dolphin Maria University, Bauchi||
Dominican University, Ibadan|DUI|
Dominion University, Ibadan||
Edusoko University, Bida||
Edwin Clark University, Kiagbodo|ECU|Delta
Ekiti-North University, Ire-Ekiti||
Eko University of Medicine and Health Sciences, Ijanikin|EKOUNIMED|Lagos
El-Amin University, Minna||
Elizade University, Ilara-Mokin||Ondo
Elrazi Medical University, Kano||
Emmanuel Ekot University, Eket||
Eranova University, Abuja||
European University of Nigeria, Abuja||
Euston University, Abakaliki||
Evangel University, Akaeze|EUA|Ebonyi
Fortune University, Magama Gumau||Bauchi
Fountain University, Osogbo||
Franco British International University, Kaduna||
Frontier Open University, Ilorin||
Gerar University of Medical Science, Imope-Ijebu||
Glorious Vision University, Ogwa|GVU|Samuel Adegboyega University SAU Edo
Godday Erewa University, Sapele||
Godfrey Okoye University|GOUNI|GOU Enugu
Godswill Akpabio University, Uyo||
Greenfield University, Kaduna|GFU|
Greenland University, Jalingo||
Gregory University, Uturu|GUU|Abia
Hallmark University, Ijebu-Itele||
Havilla University, Nde-Ikom||Cross River
Heerey University, Aba||
Hensard University, Toru-Orua||Bayelsa
Hezekiah University, Umudi||Imo
High Flyers University, Ikere-Ekiti||
Hillside University of Science and Technology, Okemesi||Ekiti
Huda University, Gusau||
Iconic Open University, Sokoto||
Igbinedion University, Okada|IUO|Edo
Isaac Balami University of Aeronautics and Management||Lagos
James Hope University, Lagos|JHU|
JEFAP University, Suleja||
Jewel University, Gombe||
Jimoh Babalola University, Ilorin||
Joseph Ayo Babalola University|JABU|Ikeji-Arakeji Osun
Karl-Kumm University, Vom||Plateau
Kevin Eze University, Mgbowo||Enugu
Khadija University, Majia|KUM|Jigawa
Khalifa Isiyaku Rabiu University, Kano|KHAIRUN|
Kings University, Ode-Omu||Osun
KolaDaisi University, Ibadan|KDU|Kola Daisi
Kwararafa University, Wukari||
Landmark University, Omu-Aran|LMU|Kwara
Lead City University, Ibadan|LCU|
Leadership University, Abuja||
Legacy University, Okija||Anambra
Legend Metropolitan University, Abuja||
Lens University, Ilemona||Kwara
Lighthouse University, Evbuobanosa||Edo
Lux Mundi University, Umuahia||
Madonna University, Okija||Elele Akpugo
Maduka University, Ekwegbe||Enugu
Maranatha University, Lagos||
Margaret Lawrence University, Umunede||Delta
Maria Assumpta University, Owerri||
Maryam Abacha American University of Nigeria, Kano|MAAUN|
McPherson University, Seriki-Sotayo|MCU|Ogun
Mercy Medical University, Iwo||
Mewar International University, Masaka||Nasarawa
Michael and Cecilia Ibru University|MCIU|Agbarha-Otor Delta
Millennium Crest University, Ikare-Akoko||
Minaret University, Ikirun||
Miva Open University|MIVA|Abuja
Monarch University, Iyesi-Ota||Ogun
Mountain Top University|MTU|Prayer City MFM
Mu'azu University, Minna||
Mudiame University, Irrua||Edo
Muhammad Kamalud-Deen University, Ilorin||Kwara
Nancy Ann Spring University, Makurdi||
New City University, Ayetoro||Ogun
Newgate University, Minna||
Nigerian British University, Asa||Abia
Nigerian University of Technology and Management|NUTM|Apapa Lagos
Nile University of Nigeria|NILE|NUN Nigerian Turkish Abuja
Nok University, Kachia|NUK|
North-Eastern University, Gombe||
North-West University, Sokoto||
Novena University, Ogume||Delta
Obokun University, Ilase-Ijesa||
Obong University, Obong Ntak||Akwa Ibom
Oduduwa University, Ipetumodu|OUI|Ife
Ojaja University, Eiyenkorin||Kwara
Okunland University, Isanlu||Kogi
Omega University, Kaduna||
Owolabi University, Oke-Ila Orangun||
Oyo Empire University, Kishi||
PAMO University of Medical Sciences|PUMS|Port Harcourt
Pan-Atlantic University|PAU|Lagos Business School LBS Ajah
Paul University, Awka||
Peaceland University, Enugu|PUE|
Pearl University, Calabar||
Peter University, Achina-Onneh||Anambra
Philomath University, Kuje||Abuja
Phoenix University, Agwada||Nasarawa
Precious Cornerstone University, Ibadan|PCU|
Prime University, Kuje||Abuja
Rayhaan University, Kebbi||
Redeemer's University, Ede|RUN|Redeemers
Regnum Medical University, Lagos||
Renaissance University, Enugu||Ugbawka
Rhema University, Aba||Obeama-Asa Abia
Ritman University, Ikot Ekpene||Akwa Ibom
Saisa University of Medical Sciences and Technology, Sokoto||
Salem University, Lokoja||
Sam Maris University|SMU|Supare Ondo
Sani Bello University, Kontagora||
Shanahan University, Onitsha||
SKAUP Open University, Abuja||
Skyline University Nigeria|SUN|Kano
Southern Atlantic University, Uyo||
Southwestern University, Okun-Owa||Ogun
Spiritan University, Nneochi||Abia
Sports University, Idumuje-Ugboko||Delta
Stella Maris University, Umuechem||Rivers
Summit University, Offa||Kwara
Tansian University, Umunya||Anambra
Tazkiyah University, Kaduna||
The Rock University, Awo-Omamma||Imo
Thomas Adewumi University, Oko-Irese|TAU|Kwara
Tonnie Iredia University of Communication, Benin City||
Topfaith University, Mkpatak||Akwa Ibom
Transatlantic University of Medicine and Health Sciences, Umuchukwu||Anambra
Trinity University, Yaba||Lagos Ogun
Ummah University of Nigeria, Abuja||
Unique Open University, Ojo||Lagos
University of Fortune, Igbotako||Ondo
University of Mkar|UNIMKAR|Hilltop Benue
University of Offa||Kwara
University on the Niger, Umunya||Anambra
Venite University, Iloro-Ekiti||
Veritas University, Abuja|VUNA|Catholic University of Nigeria
Vision University, Ikogbo||Ogun
Wellspring University, Evbuobanosa||Edo
Wesley University, Ondo||
West Midlands Open University, Ibadan||
Western Delta University, Oghara|WDU|
Westland University, Iwo||
Wigwe University, Isiokpo||Rivers
Akanu Ibiam Federal Polytechnic, Unwana|AIFPU|Ebonyi
Auchi Polytechnic|AUCHI POLY|
Federal Polytechnic, Ado-Ekiti||
Federal Polytechnic, Ayede||Oyo
Federal Polytechnic, Bali||Taraba
Federal Polytechnic, Bauchi||
Federal Polytechnic, Bida||Niger
Federal Polytechnic, Damaturu||Yobe
Federal Polytechnic, Daura||Katsina
Federal Polytechnic, Ede||Osun
Federal Polytechnic, Ekowe||Bayelsa
Federal Polytechnic, Idah||Kogi
Federal Polytechnic, Ilaro|ILARO POLY|Ogun
Federal Polytechnic, Ile-Oluji||Ondo
Federal Polytechnic, Kabo||Kano
Federal Polytechnic, Kaltungo||Gombe
Federal Polytechnic, Kaura-Namoda||Zamfara
Federal Polytechnic, Monguno||Borno
Federal Polytechnic, Mubi||Adamawa
Federal Polytechnic, Nasarawa||
Federal Polytechnic, Nekede|NEKEDE POLY|Owerri Imo
Federal Polytechnic, Ngodo-Isuochi||Abia
Federal Polytechnic, Offa|OFFA POLY|Kwara
Federal Polytechnic, Ohodo||Enugu
Federal Polytechnic, Oko|OKO POLY|Anambra
Federal Polytechnic, Orogun||Delta
Federal Polytechnic, Shendam||Nyak Plateau
Federal Polytechnic, Ugep||Cross River
Federal Polytechnic, Ukana||Akwa Ibom
Federal Polytechnic, Wannune||Benue
Federal Polytechnic of Oil and Gas, Bonny||Rivers
Hussaini Adamu Federal Polytechnic, Kazaure|HAFEDPOLY|Jigawa
Kaduna Polytechnic|KADPOLY|
Maritime Academy of Nigeria, Oron|MAN|
National Institute of Construction Technology and Management, Uromi|NICTM|
Nigerian Army College of Environmental Science and Technology, Makurdi|NACEST|
Nigerian College of Aviation Technology, Zaria|NCAT|
Petroleum Training Institute, Effurun|PTI|Warri
Waziri Umaru Federal Polytechnic, Birnin Kebbi|WUFEDPOLY|
Yaba College of Technology|YABATECH|Yaba Tech Lagos
Abdu Gusau Polytechnic, Talata Mafara||Zamfara
Abia State Polytechnic, Aba|ABIA POLY|Ogbonnaya Onu Polytechnic
Abraham Adesanya Polytechnic, Ijebu-Igbo|AAPOLY|
Abubakar Tatari Ali Polytechnic, Bauchi|ATAP|
Adamawa State Polytechnic, Yola||
Adeseun Ogundoyin Polytechnic, Eruwa|AOPE|Ibarapa Oyo
Akwa Ibom State College of Arts and Science||
Akwa Ibom State Polytechnic, Ikot Osurua|AKWAPOLY|
Anambra State Polytechnic, Mgbakwu||
Bayelsa State Polytechnic, Aleibiri||
Benue State Polytechnic, Ugbokolo|BENPOLY|
Binyaminu Usman Polytechnic, Hadejia||Jigawa
Captain Elechi Amadi Polytechnic, Port Harcourt||Port Harcourt Polytechnic Rivers State College of Arts and Science
College of Administration, Management and Technology, Potiskum||Yobe
College of Agriculture, Science and Technology, Gujba||Yobe
College of Agriculture, Science and Technology, Lafia||Nasarawa
Cross River Institute of Technology and Management, Ugep|ITM|
D.S. Adegbenro ICT Polytechnic, Itori-Ewekoro|DSADEGBENRO|Gateway ICT Polytechnic Ogun
Delta State Maritime Polytechnic, Burutu||
Delta State Polytechnic, Ogwashi-Uku||
Delta State Polytechnic, Otefe-Oghara||
Edo State Polytechnic, Usen||
Ekiti State College of Agriculture and Technology, Isan-Ekiti||
Gateway Polytechnic, Saapade|GAPOSA|
Gombe State Polytechnic, Bajoga||
Hassan Usman Katsina Polytechnic|HUKPOLY|
Imo State Polytechnic, Umuagwo|IMO POLY|
Institute of Management and Technology, Enugu|IMT|
Isa Mustapha Agwai Polytechnic, Lafia|IMAP|Nasarawa State Polytechnic NASPOLY
Jigawa State Polytechnic, Dutse|JIGPOLY|
Kano State Polytechnic|KANO POLY|
Katsina State Institute of Technology and Management|KSITM|
Kebbi State Polytechnic, Dakingari||
Kenule Beeson Saro-Wiwa Polytechnic, Bori|KENPOLY|Rivers State Polytechnic
Kogi State Polytechnic, Lokoja|KSP|
Kwara State Polytechnic, Ilorin|KWARAPOLY|
Lagos State Polytechnic|LASPOTECH|Ikorodu
Mai Idris Alooma Polytechnic, Geidam||Yobe
Moshood Abiola Polytechnic, Abeokuta|MAPOLY|
Niger State Polytechnic, Zungeru||
Nuhu Bamalli Polytechnic, Zaria|NUBAPOLY|
Ogun State Institute of Technology, Igbesa|OGITECH|
Osun State College of Technology, Esa-Oke|OSCOTECH|
Osun State Polytechnic, Iree|OSPOLY|
Oyo State College of Agriculture and Technology, Igboora|OYSCATECH|
Plateau State Polytechnic, Barkin Ladi|PLAPOLY|
Ramat Polytechnic, Maiduguri|RAMPOLY|
Rufus Giwa Polytechnic, Owo|RUGIPO|Ondo State Polytechnic
Taraba State Polytechnic, Suntai||
The Oke-Ogun Polytechnic, Saki|TOPS|
The Polytechnic, Ibadan|POLY IBADAN|Ibadan Polytechnic
The Polytechnic, Iresi||Osun
Umaru Ali Shinkafi Polytechnic, Sokoto|UASPOLY|Sokoto State Polytechnic
Ajayi Polytechnic, Ikere-Ekiti||
Allover Central Polytechnic, Ota|ACP|
American Polytechnic||
Ashi Polytechnic||
Bellarks Polytechnic||
Best Solution Polytechnic, Akure||
Bolmor Polytechnic, Ibadan||
Brainfill Polytechnic||
British Transatlantic Polytechnic||
Calvary Polytechnic||
Citi Polytechnic, Abuja||
Coastal Polytechnic, Apapa||Lagos
Covenant Polytechnic, Aba||
Crown Polytechnic, Ado-Ekiti||
Daboss Polytechnic||
Distinct Polytechnic||
Dorben Polytechnic, Abuja||
Eastern Polytechnic, Port Harcourt||
Edward Olaseni Polytechnic||
Ekiti City Polytechnic||
Eko College of Management and Technology||Ekocity Lagos
Enville Polytechnic||
Fidei Polytechnic, Gboko||
First City Polytechnic||
Foundation Polytechnic||
Gboko Polytechnic||Benue
Global Polytechnic, Akure||
Gloryland Polytechnic||
Grace Polytechnic, Surulere||Lagos
Graceland Polytechnic, Offa||
Grundtvig Polytechnic, Oba||Anambra
Harry Pass Polytechnic||Benue
Harvard Polytechnic||
Heritage Polytechnic, Eket||
Hope Polytechnic||
I-con Universal Polytechnic||
Ibadan City Polytechnic||
Ibom Metropolitan Polytechnic, Uyo||
Igbajo Polytechnic||Osun
Iheachukwu Madubuike Institute of Technology||Abia
Inspire Polytechnic||
Interlink Polytechnic, Ijebu-Jesa||
Iwo City Polytechnic||
Kings Polytechnic||
Lagos City Polytechnic, Ikeja|LCP|
Landmark Polytechnic||
Lens Polytechnic, Offa||
Lighthouse Polytechnic||
Loam Polytechnic||
Marist Polytechnic||Enugu
Mater Dei Polytechnic||Enugu
Montgomery Polytechnic||
NACABS Polytechnic, Akwanga||
Nation Builders Polytechnic||
Newland Polytechnic||
NOGAK Polytechnic, Ikom||
Novelty Polytechnic||
Our Saviour Institute of Science and Technology, Enugu|OSISATECH|
Paramount Polytechnic||
Prime Polytechnic||Kogi
Ronik Polytechnic, Ikeja||Lagos
SAF Polytechnic, Iseyin||
Shaka Polytechnic, Benin City||
Stars Polytechnic||
Sure Foundation Polytechnic||
Temple Gate Polytechnic, Aba||
The Polytechnic, Igbo-Owu||Kwara
The Polytechnic, Ile-Ife|POLY IFE|
Trinity Polytechnic||
United Polytechnic||
Villanova Polytechnic, Imesi-Ile||
Vineyard Polytechnic||
Westland Polytechnic||
Federal College of Education, Abeokuta||Osiele
Federal College of Education (Technical), Akoka||Lagos
Federal College of Education (Technical), Asaba||Delta
Federal College of Education (Technical), Bichi||Kano
Federal College of Education, Eha-Amufu||Enugu
Federal College of Education (Technical), Gombe||
Federal College of Education (Technical), Gusau||Zamfara
Federal College of Education, Ididep||Akwa Ibom
Federal College of Education, Iwo||Osun
Federal College of Education, Kano||
Federal College of Education, Katsina||
Federal College of Education, Kontagora||Niger
Federal College of Education, Obudu||Cross River
Federal College of Education, Okene||Kogi
Federal College of Education (Technical), Omoku||Rivers
Federal College of Education (Special), Oyo||
Federal College of Education, Pankshin||Plateau
Federal College of Education (Technical), Potiskum||Yobe
Federal College of Education (Technical), Umunze||Anambra
Federal College of Education, Yola||Adamawa
Federal College of Education, Zaria||Kaduna
Ansar-Ud-Deen College of Education, Isolo||Lagos
City College of Education, Mararaba||
Delar College of Education, Ibadan||
Havard Wilson College of Education, Aba||
Institute of Ecumenical Education, Enugu||Thinkers Corner
Muftau Olanihun College of Education, Ibadan||
Nana Aishat Memorial College of Education, Ilorin||
Nigerian Army School of Education, Ilorin|NASE|
Piaget College of Education, Abeokuta||
St. Augustine College of Education, Akoka||Lagos
Yewa Central College of Education||Abeokuta Ogun
`
export type School = { name: string; short: string; find: string }
/** Small letters, no marks, one space: so "Obafemi-Awolowo" and "obafemi awolowo" are the same. */
export const bare = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019`.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
export const SCHOOLS: School[] = LIST.trim().split('\n').map((l) => { const [name = '', short = '', more = ''] = l.split('|'); return { name, short, find: ` ${bare(`${name} ${short} ${more}`)} ` } }).sort((a, b) => a.name.localeCompare(b.name))

const EXACT = new Map<string, string>(), twice = new Set<string>()
for (const s of SCHOOLS) { EXACT.set(bare(s.name), s.name); const town = s.name.split(',')[0]!; for (const k of [bare(s.short), town === s.name ? '' : bare(town)]) if (k && !EXACT.has(k)) EXACT.set(k, s.name); else if (k && EXACT.get(k) !== s.name) twice.add(k) }
for (const k of twice) if (!SCHOOLS.some((s) => bare(s.name) === k)) EXACT.delete(k)
/** The name we write for a school, when what somebody wrote can only be that one. Anything else stays the way they wrote it. */
export function schoolOf(v: string): string { const t = v.trim().replace(/\s+/g, ' '), k = bare(t).replace(/^the (?=university|federal|obafemi)/, ''); return EXACT.get(bare(t)) ?? EXACT.get(k) ?? t }
/** Schools that fit what somebody typed: every word has to start a word of the school. The closest come first. */
export function findSchools(q: string): School[] {
  const k = bare(q); if (!k) return SCHOOLS; const W = k.split(' '), rank = (s: School) => (bare(s.short) === k ? 0 : bare(s.name) === k ? 1 : bare(s.short).startsWith(k) ? 2 : bare(s.name).startsWith(k) ? 3 : ` ${bare(s.name)} `.includes(` ${k}`) ? 4 : 5)
  return SCHOOLS.filter((s) => W.every((w) => s.find.includes(' ' + w))).map((s) => [rank(s), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1])
}
