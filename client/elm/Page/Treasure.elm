module Page.Treasure exposing (Msg, update, view)

import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick)
import Route
import Session exposing (Session)
import Treasure exposing (Item, Kind(..))
import Ui exposing (Icon(..))
import Words exposing (pick)


type Msg
    = Picked Item


update : Msg -> Session -> ( Session, Cmd Msg )
update (Picked item) session =
    if item.lamps > session.lamps then
        ( session, Cmd.none )

    else
        let
            next =
                Treasure.choose item session
        in
        ( next, Session.save next )


view : Session -> Html Msg
view session =
    let
        w =
            pick session.lang
    in
    Html.main_ [ A.class "treasure" ]
        [ Html.header [ A.class "page-top" ]
            [ Html.a [ A.class "icon-button", A.href (Route.toString Route.Home), A.attribute "aria-label" (w "शुरुआत पर जाएँ" "Back to start") ]
                [ Ui.icon Back ]
            , Html.h1 [] [ text (w "ख़ज़ाना" "Treasure") ]
            , Ui.lampCount session.lamps
            ]
        , Html.div [ A.class "panel shelf" ]
            (Html.p [ A.class "hint" ]
                [ text
                    (w "हर खेल पूरा करने पर 1 दीया, जीतने पर 3, और रोज़ दादाजी से 1।"
                        "1 lamp for every game you finish, 3 for a win, and 1 a day from Dadaji."
                    )
                ]
                :: (case Treasure.promise session of
                        Just promise ->
                            Html.p [] [ Html.strong [] [ text promise ] ]

                        Nothing ->
                            Html.p [] [ Html.strong [] [ text (w "पूरा ख़ज़ाना आपका!" "The whole treasure is yours!") ] ]
                   )
                :: List.concatMap (section session)
                    [ ( Pawns, w "मोहरे" "Pawns" ), ( Die, w "पासा" "Die" ), ( Hall, w "महल" "Hall" ) ]
            )
        ]


section : Session -> ( Kind, String ) -> List (Html Msg)
section session ( kind, title ) =
    [ Html.h2 [] [ text title ]
    , Html.div [ A.class "items" ]
        (Treasure.items |> List.filter (\item -> item.kind == kind) |> List.map (viewItem session))
    ]


viewItem : Session -> Item -> Html Msg
viewItem session item =
    let
        locked =
            item.lamps > session.lamps

        chosen =
            Treasure.chosen session item
    in
    Html.button
        [ A.type_ "button"
        , A.classList [ ( "item", True ), ( "locked", locked ), ( "chosen", chosen ) ]
        , A.disabled locked
        , A.attribute "aria-pressed"
            (if chosen then
                "true"

             else
                "false"
            )
        , onClick (Picked item)
        ]
        [ Html.img [ A.src (Treasure.picture item), A.alt "" ] []
        , Html.strong [] [ text (Treasure.name session.lang item) ]
        , if locked then
            Ui.lampCount item.lamps

          else
            Html.small []
                [ text
                    (if chosen then
                        pick session.lang "✓ लगा हुआ" "✓ In use"

                     else
                        pick session.lang "लगाएँ" "Use"
                    )
                ]
        ]
